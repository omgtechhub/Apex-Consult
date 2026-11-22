import "server-only";

import { and, eq } from "drizzle-orm";

import { db } from "@/db";
import { activityLog, payments, referralAttributions } from "@/db/schema";
import { recordCommissionForPayment, reverseCommissionForPayment } from "./commissions";
import { attributionByEmail, attributionByEnquiryRef, isSelfReferral } from "./attribution";
import { newReference } from "@/lib/payments/paystack";

/**
 * Offline payments: money that arrived outside the gateway.
 * ----------------------------------------------------------------------------
 * The brief's WhatsApp path, end to end. A referred visitor clicks the
 * WhatsApp button, their prefilled message carries an enquiry reference, the
 * conversation and the bank transfer happen entirely off-site, and this module
 * is how that becomes a commission.
 *
 * THE TWO-STEP IS THE WHOLE POINT
 *
 *   step 1  `recordOfflinePayment()`  any staff member, status `pending`
 *   step 2  `verifyOfflinePayment()`  ADMIN ONLY, status `success`
 *
 * Only step 2 creates a commission. Splitting them means the person who was
 * told "I have sent the transfer" is not the person who confirms the money is
 * in the account — and a consultant cannot, alone, cause a payout. For an
 * offline payment there is no gateway to vouch for anything, so that
 * separation is the only control available, and collapsing the two steps into
 * one form would remove it entirely.
 *
 * Offline payments live in the SAME `payments` table as Paystack ones, with
 * `provider = 'offline'`. The schema comment on that column anticipated
 * exactly this ("a manually-reconciled bank transfer does not need a schema
 * change to sit alongside Paystack history"), and it means every report,
 * every total and the whole commission engine work on both rails without a
 * second code path.
 */

/* -------------------------------------------------------------------------- */
/*  Recording                                                                */
/* -------------------------------------------------------------------------- */

export type RecordOfflineInput = {
  customerName: string;
  customerEmail: string;
  customerPhone?: string | null;
  service: string;
  milestone: string;
  amountSubunit: number;
  offlineMethod: string;
  evidenceRef?: string | null;
  /** The enquiry reference from the WhatsApp conversation, if there was one. */
  enquiryRef?: string | null;
  note?: string | null;
  staffUserId: string;
};

export type RecordOfflineResult =
  | {
      state: "recorded";
      paymentId: string;
      reference: string;
      /** Null when the payment could not be tied to any affiliate. */
      attribution: { affiliateId: string; enquiryRef: string; source: string } | null;
    }
  | { state: "error"; message: string };

/**
 * Records an offline payment as `pending`. Creates no commission.
 *
 * Attribution is resolved here rather than at verification time so the admin
 * reviewing it can SEE which affiliate stands to be credited before they
 * confirm the money. A verification step that silently decides who gets paid
 * is not a review.
 */
export async function recordOfflinePayment(
  input: RecordOfflineInput,
): Promise<RecordOfflineResult> {
  if (!Number.isInteger(input.amountSubunit) || input.amountSubunit <= 0) {
    return { state: "error", message: "The amount must be a positive figure." };
  }

  try {
    /* ---- Resolve the affiliate ------------------------------------------- */

    // The enquiry reference first: it is the strongest offline signal, because
    // it was issued by us and quoted back by the client.
    let attribution = input.enquiryRef
      ? await attributionByEnquiryRef(input.enquiryRef)
      : null;

    // Then the email, which re-finds a link already recorded against this
    // address by a form submission.
    if (!attribution) {
      attribution = await attributionByEmail(input.customerEmail);
    }

    if (
      attribution &&
      isSelfReferral(attribution, {
        email: input.customerEmail,
        phone: input.customerPhone,
      })
    ) {
      attribution = null;
    }

    /**
     * `OFF-` prefixed reference, from the same generator the gateway path uses.
     *
     * A distinct prefix so a reference is self-describing in a bank
     * reconciliation — `OFF-…` could not have come from Paystack — while still
     * being unique across the one `payments.reference` index that both rails
     * share.
     */
    const reference = newReference("OFF");

    const [created] = await db
      .insert(payments)
      .values({
        reference,
        provider: "offline",
        customerName: input.customerName,
        customerEmail: input.customerEmail,
        customerPhone: input.customerPhone || null,
        service: input.service,
        milestone: input.milestone,
        amountSubunit: input.amountSubunit,
        currency: "NGN",
        // PENDING. Not success. The money is not confirmed until an admin says
        // so, and `recordCommissionForPayment` refuses anything but `success`
        // with a `paidAt`.
        status: "pending",
        offlineMethod: input.offlineMethod,
        evidenceRef: input.evidenceRef || null,
        note: input.note || null,
        recordedBy: input.staffUserId,
        affiliateId: attribution?.affiliateId ?? null,
        referralAttributionId: attribution?.id ?? null,
        attributionSource: attribution ? (input.enquiryRef ? "admin" : "email") : null,
      })
      .returning({ id: payments.id, reference: payments.reference });

    if (!created) return { state: "error", message: "The payment could not be recorded." };

    // Keep the lead record in step, so the admin's referral list shows the
    // client's details against the enquiry.
    if (attribution) {
      await db
        .update(referralAttributions)
        .set({ lastEnquiryAt: new Date(), lastEnquiryChannel: "payment", updatedAt: new Date() })
        .where(eq(referralAttributions.id, attribution.id));
    }

    await db.insert(activityLog).values({
      userId: input.staffUserId,
      action: "recorded an offline payment",
      entityType: "payment",
      entityId: created.id,
      detail: `${created.reference} · ${input.amountSubunit} kobo · ${input.customerEmail}${
        attribution ? ` · referred by affiliate ${attribution.affiliateId}` : ""
      }`,
    });

    return {
      state: "recorded",
      paymentId: created.id,
      reference: created.reference,
      attribution: attribution
        ? {
            affiliateId: attribution.affiliateId,
            enquiryRef: attribution.enquiryRef,
            source: input.enquiryRef ? "enquiry reference" : "email match",
          }
        : null,
    };
  } catch (error) {
    console.error("[affiliate] could not record an offline payment:", error);
    return {
      state: "error",
      message: error instanceof Error ? error.message : "The payment could not be recorded.",
    };
  }
}

/* -------------------------------------------------------------------------- */
/*  Verification                                                             */
/* -------------------------------------------------------------------------- */

export type VerifyOfflineResult =
  | { state: "verified"; commission: "created" | "none"; amountSubunit?: number }
  | { state: "error"; message: string };

/**
 * Confirms an offline payment and creates its commission. ADMIN ONLY — the
 * caller is responsible for that check, and every caller in this codebase
 * makes it with `can(user, "verify-payments")`.
 *
 * `status = 'pending'` in the WHERE clause is the idempotency guard: two
 * admins verifying the same payment at once both run this, and the second
 * matches zero rows. So the commission insert that follows happens on exactly
 * one of them — and even if it did not, the UNIQUE constraint on
 * `commissions.payment_id` would catch it.
 */
export async function verifyOfflinePayment(
  paymentId: string,
  adminUserId: string,
): Promise<VerifyOfflineResult> {
  try {
    const verifiedAt = new Date();

    const updated = await db
      .update(payments)
      .set({
        status: "success",
        // `paidAt` is the field `recordCommissionForPayment` insists on. For an
        // offline payment the moment of verification IS the moment we know the
        // money is ours.
        paidAt: verifiedAt,
        verifiedBy: adminUserId,
        verifiedAt,
        gatewayResponse: "Verified manually by an administrator",
        updatedAt: verifiedAt,
      })
      .where(
        and(
          eq(payments.id, paymentId),
          eq(payments.status, "pending"),
          // Scoped to offline rows, so this can never be used to mark a
          // Paystack payment successful without the gateway agreeing.
          eq(payments.provider, "offline"),
        ),
      )
      .returning({ id: payments.id, reference: payments.reference });

    const row = updated[0];

    if (!row) {
      return {
        state: "error",
        message: "That payment is not an unverified offline payment.",
      };
    }

    const outcome = await recordCommissionForPayment(row.id);

    await db.insert(activityLog).values({
      userId: adminUserId,
      action: "verified an offline payment",
      entityType: "payment",
      entityId: row.id,
      detail: `${row.reference} · commission ${outcome.state}`,
    });

    return {
      state: "verified",
      commission: outcome.state === "created" ? "created" : "none",
      ...(outcome.state === "created" ? { amountSubunit: outcome.amountSubunit } : {}),
    };
  } catch (error) {
    console.error(`[affiliate] could not verify offline payment ${paymentId}:`, error);
    return {
      state: "error",
      message: error instanceof Error ? error.message : "The payment could not be verified.",
    };
  }
}

/**
 * Marks a recorded offline payment as never having arrived, or reverses a
 * verified one.
 *
 * Both cases are one function because the outcome is the same — the payment is
 * not money we have — but the commission handling differs, and
 * `reverseCommissionForPayment` already distinguishes them: it reverses a
 * credited commission and simply marks an uncredited one, so there is nothing
 * for this function to branch on.
 */
export async function cancelOfflinePayment(
  paymentId: string,
  adminUserId: string,
  reason: string,
): Promise<{ ok: boolean; message?: string }> {
  try {
    const updated = await db
      .update(payments)
      .set({
        status: "failed",
        gatewayResponse: `Cancelled by an administrator: ${reason}`.slice(0, 500),
        refundedAt: new Date(),
        refundReason: reason.slice(0, 1000),
        updatedAt: new Date(),
      })
      .where(and(eq(payments.id, paymentId), eq(payments.provider, "offline")))
      .returning({ id: payments.id, reference: payments.reference });

    const row = updated[0];
    if (!row) return { ok: false, message: "That offline payment no longer exists." };

    await reverseCommissionForPayment(
      row.reference,
      `Offline payment cancelled: ${reason}`.slice(0, 500),
      adminUserId,
    );

    await db.insert(activityLog).values({
      userId: adminUserId,
      action: "cancelled an offline payment",
      entityType: "payment",
      entityId: row.id,
      detail: `${row.reference} · ${reason.slice(0, 200)}`,
    });

    return { ok: true };
  } catch (error) {
    console.error(`[affiliate] could not cancel offline payment ${paymentId}:`, error);
    return { ok: false, message: "The payment could not be cancelled." };
  }
}

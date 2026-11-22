import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/db";
import { bookings, payments } from "@/db/schema";

import {
  recordCommissionForPayment,
  reverseCommissionForPayment,
} from "@/lib/affiliate/commissions";

import { PaystackApiError, verifyTransaction } from "./paystack";

/**
 * Settlement: turning a gateway result into our own record of it.
 * ----------------------------------------------------------------------------
 * Two independent things tell us a payment finished:
 *
 *   1. the customer's browser arriving at /pay/callback, and
 *   2. Paystack's webhook hitting /api/payments/webhook.
 *
 * Either can arrive first, both can arrive, and in local development only the
 * first one ever arrives (Paystack cannot reach a laptop on a home LAN). So
 * settlement has to be idempotent and has to work from either trigger — which
 * is why both call this one function instead of each updating rows themselves.
 *
 * The browser redirect is a *trigger*, never evidence. It carries a reference
 * in a query string that anyone can edit, so this function always re-asks
 * Paystack what happened and writes only what Paystack said.
 */

export type SettlementOutcome =
  | {
      state: "paid";
      reference: string;
      amountSubunit: number;
      currency: string;
      channel: string | null;
      paidAt: Date | null;
      customerName: string | null;
      customerEmail: string | null;
      service: string | null;
      milestone: string;
    }
  | {
      state: "failed" | "pending";
      reference: string;
      /** Gateway wording where there is any, e.g. "Declined by bank". */
      message: string | null;
    }
  | {
      state: "unknown-reference";
      reference: string;
    }
  | {
      state: "gateway-error";
      reference: string;
      message: string;
    };

/**
 * Maps Paystack's status vocabulary onto ours.
 *
 * Paystack reports `abandoned` for a checkout the customer walked away from.
 * That is stored verbatim rather than folded into `failed`, because the two
 * need different follow-up: a declined card is a support conversation, an
 * abandoned checkout is a reminder email.
 */
function toLocalStatus(paystackStatus: string): string {
  switch (paystackStatus) {
    case "success":
      return "success";
    case "failed":
      return "failed";
    case "abandoned":
      return "abandoned";
    default:
      return "pending";
  }
}

/**
 * Verifies `reference` against Paystack and brings our rows in line with it.
 *
 * Safe to call repeatedly for the same reference. A row already marked
 * `success` is not re-settled: `paidAt` keeps the moment the money actually
 * moved rather than drifting forward every time somebody reloads the receipt.
 */
export async function settlePayment(
  reference: string,
): Promise<SettlementOutcome> {
  const trimmed = reference.trim();

  if (!trimmed) {
    return { state: "unknown-reference", reference };
  }

  const [existing] = await db
    .select()
    .from(payments)
    .where(eq(payments.reference, trimmed))
    .limit(1);

  // A reference we never issued. Almost always a hand-edited URL, so it gets
  // the same answer as a typo rather than anything that confirms or denies the
  // existence of someone else's transaction.
  if (!existing) {
    return { state: "unknown-reference", reference: trimmed };
  }

  // Already settled successfully — answer from our own record and leave the
  // gateway alone. This is the common path: a customer reloading the receipt.
  if (existing.status === "success") {
    /**
     * The commission hook runs on this path too, not only on first settlement.
     *
     * It looks redundant and is not. A payment can reach `success` and then
     * fail to produce a commission — the affiliate tables did not exist yet,
     * the insert hit a transient error, the affiliate was approved an hour
     * later. Calling it here means the next webhook retry or receipt reload
     * repairs that, instead of the commission being lost because the one
     * moment it could have been created has passed.
     *
     * It is idempotent (UNIQUE on `commissions.payment_id`), so the common
     * case — a customer reloading a receipt on an already-commissioned
     * payment — is one indexed lookup that writes nothing.
     */
    await creditAffiliate(existing.id, existing.reference);

    return {
      state: "paid",
      reference: existing.reference,
      amountSubunit: existing.amountSubunit,
      currency: existing.currency,
      channel: existing.channel,
      paidAt: existing.paidAt,
      customerName: existing.customerName,
      customerEmail: existing.customerEmail,
      service: existing.service,
      milestone: existing.milestone,
    };
  }

  let verified;

  try {
    verified = await verifyTransaction(trimmed);
  } catch (error) {
    // The payment may well have succeeded; we just could not confirm it. The
    // row stays `pending` so the webhook, or a reload, can settle it later.
    // Nothing is marked failed on the strength of our own network trouble.
    const message =
      error instanceof PaystackApiError
        ? error.message
        : "Could not confirm this payment with Paystack";

    console.error(`[payments] verify failed for ${trimmed}:`, error);

    return { state: "gateway-error", reference: trimmed, message };
  }

  const localStatus = toLocalStatus(verified.status);

  /**
   * Amount tamper check.
   *
   * We told Paystack what to charge, so a mismatch means either the
   * transaction was initialised elsewhere or the reference has been reused.
   * Either way it is not a payment for this invoice, so it is recorded but
   * never reported as paid.
   */
  const amountMatches = verified.amountSubunit === existing.amountSubunit;

  if (localStatus === "success" && !amountMatches) {
    console.error(
      `[payments] amount mismatch on ${trimmed}: expected ${existing.amountSubunit} kobo, gateway charged ${verified.amountSubunit} kobo`,
    );
  }

  const settledOk = localStatus === "success" && amountMatches;

  await db
    .update(payments)
    .set({
      status: settledOk ? "success" : localStatus === "success" ? "failed" : localStatus,
      channel: verified.channel,
      gatewayResponse: amountMatches
        ? verified.gatewayResponse
        : `Amount mismatch: charged ${verified.amountSubunit} kobo against an invoice for ${existing.amountSubunit} kobo`,
      providerTransactionId: verified.providerTransactionId,
      providerPayload: verified.raw,
      paidAt: settledOk ? (verified.paidAt ?? new Date()) : null,
      updatedAt: new Date(),
    })
    .where(eq(payments.reference, trimmed));

  // Keep the booking's own payment flag in step, so the admin bookings list
  // shows paid state without having to join across to payments.
  if (settledOk && existing.bookingId) {
    await db
      .update(bookings)
      .set({
        paymentStatus: existing.milestone === "full" ? "paid" : "part-paid",
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, existing.bookingId));
  }

  if (settledOk) {
    // The payment has just been confirmed by the gateway. This is where a
    // referred payment earns its commission, and the ONLY place an online
    // payment can — see the note on `creditAffiliate` below.
    await creditAffiliate(existing.id, existing.reference);

    return {
      state: "paid",
      reference: existing.reference,
      amountSubunit: existing.amountSubunit,
      currency: existing.currency,
      channel: verified.channel,
      paidAt: verified.paidAt ?? new Date(),
      customerName: existing.customerName,
      customerEmail: existing.customerEmail,
      service: existing.service,
      milestone: existing.milestone,
    };
  }

  return {
    state: localStatus === "pending" ? "pending" : "failed",
    reference: existing.reference,
    message: amountMatches
      ? verified.gatewayResponse
      : "This payment could not be matched to its invoice. Please contact us before trying again.",
  };
}

/* ==========================================================================
   Affiliate commission hook
   --------------------------------------------------------------------------
   The seam between settlement and the affiliate programme. Deliberately the
   ONLY seam: `settlePayment()` above is unchanged except for two calls to the
   function below, so the settlement logic that was already working and
   reconciling against Paystack is untouched.

   WHY THE COMMISSION IS CREATED HERE AND NOWHERE ELSE

   `settlePayment()` is the one function in the codebase that can move a
   payment to `success`, and it only does so after `verifyTransaction()` has
   asked Paystack what actually happened. So hanging the commission off this
   point means a commission cannot exist without a verified payment behind it.

   The alternatives were both worse:

     - In the webhook route: the webhook is not the only settlement trigger
       (the callback page is the one that works in development), so half of
       all payments would earn nothing locally and nobody would notice until
       production.
     - In the callback page: that is a browser redirect, and the brief is
       explicit that no commission may follow from one. It would also miss
       every payment where the customer closed the tab.
   ========================================================================== */

/**
 * Creates the commission for a settled payment, if one is owed.
 *
 * NEVER THROWS. A failure in the affiliate module must not turn a successful
 * payment into a failed settlement: the money has moved, the customer is
 * owed their service, and the webhook must get its 200 so Paystack stops
 * retrying. A missed commission is recoverable by hand from the payment
 * reference; a payment stuck in `pending` because a commission insert failed
 * is a support ticket and a refund request.
 *
 * This is the same reasoning as `resolvePaymentAttribution` in
 * `src/lib/affiliate/payment-link.ts`: the programme is additive, so it fails
 * quietly and loudly in the log, never upward into the payment path.
 */
async function creditAffiliate(paymentId: string, reference: string): Promise<void> {
  try {
    const outcome = await recordCommissionForPayment(paymentId);

    // Logged at info level only when something was actually created, so the
    // ordinary case — a non-referred payment, or a receipt reload — stays
    // silent instead of filling the log with "skipped: no-attribution".
    if (outcome.state === "created") {
      console.log(
        `[affiliate] commission of ${outcome.amountSubunit} kobo at ${outcome.rateBps}bps recorded for ${reference}`,
      );
    } else if (outcome.state === "error") {
      console.error(`[affiliate] commission error for ${reference}: ${outcome.message}`);
    }
  } catch (error) {
    console.error(`[affiliate] commission hook threw for ${reference}:`, error);
  }
}

/**
 * Records a refund or reversal against a payment and unwinds its commission.
 *
 * Called from the webhook on `refund.processed` and `charge.reversed`. Both
 * halves matter: the payment row has to show that the money went back, and the
 * commission has to come off the affiliate's balance, because a commission on
 * a refunded payment is a cost with no revenue behind it.
 *
 * `amountSubunit` is what the gateway says was refunded, which may be less
 * than the payment — a partial refund leaves the commission on the part that
 * was kept, handled by `recordCommissionForPayment`'s eligible-amount
 * calculation on any later recalculation.
 */
export async function recordRefund(
  reference: string,
  amountSubunit: number | null,
  reason: string,
): Promise<{ ok: boolean }> {
  const trimmed = reference.trim();
  if (!trimmed) return { ok: false };

  try {
    const [existing] = await db
      .select({ id: payments.id, amountSubunit: payments.amountSubunit })
      .from(payments)
      .where(eq(payments.reference, trimmed))
      .limit(1);

    if (!existing) return { ok: false };

    await db
      .update(payments)
      .set({
        refundedAt: new Date(),
        // Falls back to the full amount: a reversal event without an explicit
        // figure means the whole charge went back.
        refundedAmountSubunit: amountSubunit ?? existing.amountSubunit,
        refundReason: reason.slice(0, 1000),
        updatedAt: new Date(),
      })
      .where(eq(payments.id, existing.id));

    await reverseCommissionForPayment(trimmed, `Payment refunded: ${reason}`.slice(0, 500));

    return { ok: true };
  } catch (error) {
    console.error(`[payments] could not record a refund for ${trimmed}:`, error);
    return { ok: false };
  }
}

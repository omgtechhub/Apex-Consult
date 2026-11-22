import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";

import { db } from "@/db";
import {
  affiliateCommissions,
  affiliates,
  payments,
  referralAttributions,
} from "@/db/schema";

import { commissionFor } from "./constants";
import { appendLedgerEntry, ledgerEntryExists } from "./ledger";
import { getAffiliateSettings } from "./settings";

/**
 * Commission calculation.
 * ----------------------------------------------------------------------------
 * ONE RULE ABOVE ALL OTHERS: a commission is only ever created from a payment
 * row that is already `success` in our own database. Our database only reaches
 * `success` through `settlePayment()`, which re-verifies against the Paystack
 * API, or through an admin explicitly verifying an offline payment.
 *
 * So there is no path from "a browser arrived at a URL" to "money is owed".
 * The browser redirect to /pay/callback triggers a verification; the
 * verification is what creates the commission. A forged callback with someone
 * else's reference triggers a verification that says "not paid", and nothing
 * is written.
 *
 * INSTALMENTS come out of this for free, and that is the reason the function
 * is shaped around a payment rather than around a client. The published terms
 * are 50% / 30% / 20%, which is three separate Paystack transactions, each
 * with its own reference. Each one verifies independently and earns its own
 * commission row keyed on its own payment id. No deposit tracking, no
 * reconciling a total against instalments already counted — the sum falls out
 * of the rows. A fourth, unexpected part-payment works identically.
 */

/* -------------------------------------------------------------------------- */
/*  Creating a commission                                                    */
/* -------------------------------------------------------------------------- */

export type CommissionOutcome =
  | { state: "created"; commissionId: string; amountSubunit: number; rateBps: number }
  | { state: "already-exists"; commissionId: string }
  | {
      state: "skipped";
      reason:
        | "no-attribution"
        | "payment-not-successful"
        | "payment-missing"
        | "affiliate-not-approved"
        | "self-referral"
        | "zero-commission";
    }
  | { state: "error"; message: string };

/**
 * Creates the commission for a verified payment, if one is owed.
 *
 * Safe to call repeatedly for the same payment — which is essential, because
 * every one of these calls it:
 *
 *   - the Paystack webhook, including Paystack's automatic retries
 *   - the /pay/callback page, every time the customer reloads the receipt
 *   - an admin verifying an offline payment
 *   - an admin re-verifying one that was already verified
 *
 * Idempotency is the UNIQUE constraint on `commissions.payment_id`, caught
 * below, rather than a prior existence check. Two webhook deliveries arriving
 * together can both pass a check; only one can win the insert.
 */
export async function recordCommissionForPayment(
  paymentId: string,
): Promise<CommissionOutcome> {
  try {
    const [payment] = await db
      .select({
        id: payments.id,
        reference: payments.reference,
        status: payments.status,
        amountSubunit: payments.amountSubunit,
        currency: payments.currency,
        provider: payments.provider,
        milestone: payments.milestone,
        customerEmail: payments.customerEmail,
        customerPhone: payments.customerPhone,
        customerName: payments.customerName,
        affiliateId: payments.affiliateId,
        attributionId: payments.referralAttributionId,
        paidAt: payments.paidAt,
        refundedAt: payments.refundedAt,
        refundedAmountSubunit: payments.refundedAmountSubunit,
      })
      .from(payments)
      .where(eq(payments.id, paymentId))
      .limit(1);

    if (!payment) return { state: "skipped", reason: "payment-missing" };

    /**
     * The gate. Nothing else in this file needs to re-check it.
     *
     * BOTH conditions, not just the status. `status = 'success'` is our
     * conclusion; `paidAt` is only ever written from a gateway-confirmed
     * timestamp or an admin's explicit verification. Requiring both means a
     * row that was somehow marked successful without any confirmation of the
     * money moving still earns nothing.
     */
    if (payment.status !== "success" || !payment.paidAt) {
      return { state: "skipped", reason: "payment-not-successful" };
    }

    if (!payment.affiliateId) return { state: "skipped", reason: "no-attribution" };

    const [affiliate] = await db
      .select({
        id: affiliates.id,
        status: affiliates.status,
        email: affiliates.email,
        phone: affiliates.phone,
        rateBps: affiliates.commissionRateBps,
      })
      .from(affiliates)
      .where(eq(affiliates.id, payment.affiliateId))
      .limit(1);

    if (!affiliate || affiliate.status !== "approved") {
      return { state: "skipped", reason: "affiliate-not-approved" };
    }

    /**
     * Self-referral, re-checked HERE as well as at initialise time.
     *
     * The check at initialise time can be evaded by paying with a different
     * email than the one on the affiliate account; this one catches the case
     * where the affiliate's own details were added or changed afterwards. It
     * costs one comparison on a row we have already loaded.
     */
    const payerEmail = payment.customerEmail?.trim().toLowerCase();
    if (payerEmail && payerEmail === affiliate.email.trim().toLowerCase()) {
      return { state: "skipped", reason: "self-referral" };
    }

    const settings = await getAffiliateSettings();
    // Per-affiliate override first, then the programme default. Snapshotted
    // onto the row below so a later rate change cannot restate this one.
    const rateBps = affiliate.rateBps ?? settings.defaultCommissionBps;

    /**
     * Refunds reduce the eligible amount rather than being ignored.
     *
     * A partially refunded payment earned commission on what was kept. A fully
     * refunded one earns nothing, and `commissionFor` returns 0 for a
     * non-positive amount, which falls through to `zero-commission`.
     */
    const refunded = payment.refundedAmountSubunit ?? 0;
    const eligible = payment.amountSubunit - refunded;
    const amountSubunit = commissionFor(eligible, rateBps);

    if (amountSubunit <= 0) return { state: "skipped", reason: "zero-commission" };

    const source = payment.provider === "offline" ? "offline" : "paystack";

    /**
     * Insert and ledger credit in ONE transaction.
     *
     * Without the transaction, an auto-approving programme could create the
     * commission row and then fail before crediting the ledger, leaving a
     * commission marked `approved` that the balance does not include — money
     * owed that the affiliate cannot see or withdraw, and that no later run
     * would notice.
     */
    const created = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(affiliateCommissions)
        .values({
          affiliateId: affiliate.id,
          paymentId: payment.id,
          attributionId: payment.attributionId ?? null,
          rateBps,
          eligibleAmountSubunit: eligible,
          amountSubunit,
          currency: payment.currency,
          status: settings.autoApproveCommissions ? "approved" : "pending",
          source,
          paymentReference: payment.reference,
          milestone: payment.milestone,
          ...(settings.autoApproveCommissions ? { approvedAt: new Date() } : {}),
        })
        // The idempotency guard. A second delivery for the same payment hits
        // the UNIQUE index and is silently ignored rather than erroring —
        // `returning()` then yields nothing, which the caller reads as
        // "already exists".
        .onConflictDoNothing({ target: affiliateCommissions.paymentId })
        .returning({ id: affiliateCommissions.id });

      const row = inserted[0];
      if (!row) return null;

      if (settings.autoApproveCommissions) {
        await appendLedgerEntry(
          {
            affiliateId: affiliate.id,
            entryType: "commission",
            amountSubunit,
            sourceType: "commission",
            sourceId: row.id,
            note: `Auto-approved · payment ${payment.reference}`,
          },
          tx,
        );
      }

      // Mark the attribution converted. First conversion only — `convertedAt`
      // records when the relationship first produced money, and a second
      // instalment should not move that date forward.
      if (payment.attributionId) {
        await tx
          .update(referralAttributions)
          .set({ status: "converted", convertedAt: new Date(), updatedAt: new Date() })
          .where(
            and(
              eq(referralAttributions.id, payment.attributionId),
              isNull(referralAttributions.convertedAt),
            ),
          );
      }

      return row;
    });

    if (!created) {
      const [existing] = await db
        .select({ id: affiliateCommissions.id })
        .from(affiliateCommissions)
        .where(eq(affiliateCommissions.paymentId, payment.id))
        .limit(1);

      return { state: "already-exists", commissionId: existing?.id ?? "unknown" };
    }

    return {
      state: "created",
      commissionId: created.id,
      amountSubunit,
      rateBps,
    };
  } catch (error) {
    console.error(`[affiliate] commission failed for payment ${paymentId}:`, error);
    return {
      state: "error",
      message: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

/* -------------------------------------------------------------------------- */
/*  Approval                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Approves a pending commission, crediting the ledger.
 *
 * The `status = 'pending'` predicate in the WHERE clause is the concurrency
 * control: two admins clicking Approve at once both run this, and the second
 * `UPDATE` matches zero rows because the first already moved the status. The
 * ledger credit only happens on the branch that actually changed a row, so the
 * money is credited exactly once without any locking.
 */
export async function approveCommission(
  commissionId: string,
  adminUserId: string,
): Promise<{ ok: boolean; message?: string }> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(affiliateCommissions)
      .set({ status: "approved", approvedBy: adminUserId, approvedAt: new Date(), updatedAt: new Date() })
      .where(
        and(eq(affiliateCommissions.id, commissionId), eq(affiliateCommissions.status, "pending")),
      )
      .returning({
        id: affiliateCommissions.id,
        affiliateId: affiliateCommissions.affiliateId,
        amountSubunit: affiliateCommissions.amountSubunit,
        reference: affiliateCommissions.paymentReference,
      });

    const row = updated[0];

    if (!row) {
      return { ok: false, message: "That commission is no longer pending." };
    }

    // Belt to the braces of the status predicate above: if a ledger credit for
    // this commission somehow already exists, do not add a second.
    if (await ledgerEntryExists("commission", row.id, "commission", tx)) {
      return { ok: true };
    }

    await appendLedgerEntry(
      {
        affiliateId: row.affiliateId,
        entryType: "commission",
        amountSubunit: row.amountSubunit,
        sourceType: "commission",
        sourceId: row.id,
        note: `Approved · payment ${row.reference ?? "—"}`,
        createdBy: adminUserId,
      },
      tx,
    );

    return { ok: true };
  });
}

/** Approves every pending commission for one affiliate, in one transaction. */
export async function approveAllPending(
  affiliateId: string,
  adminUserId: string,
): Promise<{ count: number; totalSubunit: number }> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(affiliateCommissions)
      .set({ status: "approved", approvedBy: adminUserId, approvedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(affiliateCommissions.affiliateId, affiliateId),
          eq(affiliateCommissions.status, "pending"),
        ),
      )
      .returning({
        id: affiliateCommissions.id,
        amountSubunit: affiliateCommissions.amountSubunit,
        reference: affiliateCommissions.paymentReference,
      });

    let totalSubunit = 0;

    for (const row of updated) {
      if (await ledgerEntryExists("commission", row.id, "commission", tx)) continue;

      await appendLedgerEntry(
        {
          affiliateId,
          entryType: "commission",
          amountSubunit: row.amountSubunit,
          sourceType: "commission",
          sourceId: row.id,
          note: `Approved in bulk · payment ${row.reference ?? "—"}`,
          createdBy: adminUserId,
        },
        tx,
      );

      totalSubunit += row.amountSubunit;
    }

    return { count: updated.length, totalSubunit };
  });
}

/* -------------------------------------------------------------------------- */
/*  Reversal                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Reverses a commission — a refund, a chargeback, or a fraudulent claim.
 *
 * Two different jobs depending on where the commission had got to:
 *
 *   pending   -> just mark it reversed. Nothing was ever credited.
 *   approved  -> mark it reversed AND debit the ledger, because the balance
 *                currently includes money that is no longer owed.
 *   paid      -> mark it reversed and debit the ledger too. The affiliate has
 *                already been transferred this money, so the debit puts the
 *                balance into deficit, which is correct: the next commission
 *                clears it before anything becomes withdrawable again. That is
 *                the only honest way to represent "we overpaid".
 *
 * A reversal is never a delete. The row stays, with its reason, because the
 * question "why is this balance lower than the commission list implies" has to
 * have an answer in the data.
 */
export async function reverseCommission(
  commissionId: string,
  adminUserId: string | null,
  reason: string,
): Promise<{ ok: boolean; message?: string }> {
  return db.transaction(async (tx) => {
    const [commission] = await tx
      .select({
        id: affiliateCommissions.id,
        affiliateId: affiliateCommissions.affiliateId,
        amountSubunit: affiliateCommissions.amountSubunit,
        status: affiliateCommissions.status,
        reference: affiliateCommissions.paymentReference,
      })
      .from(affiliateCommissions)
      .where(eq(affiliateCommissions.id, commissionId))
      .limit(1);

    if (!commission) return { ok: false, message: "That commission no longer exists." };
    if (commission.status === "reversed") return { ok: true };

    const wasCredited = commission.status === "approved" || commission.status === "paid";

    await tx
      .update(affiliateCommissions)
      .set({
        status: "reversed",
        reversedBy: adminUserId,
        reversedAt: new Date(),
        reversalReason: reason.slice(0, 1000),
        updatedAt: new Date(),
      })
      .where(eq(affiliateCommissions.id, commissionId));

    if (wasCredited && !(await ledgerEntryExists("commission", commission.id, "commission-reversal", tx))) {
      await appendLedgerEntry(
        {
          affiliateId: commission.affiliateId,
          entryType: "commission-reversal",
          // NEGATIVE: this takes the credit back out.
          amountSubunit: -commission.amountSubunit,
          sourceType: "commission",
          sourceId: commission.id,
          note: `Reversed · ${reason.slice(0, 200)}`,
          createdBy: adminUserId,
        },
        tx,
      );
    }

    return { ok: true };
  });
}

/**
 * Reverses whatever commission a refunded payment produced.
 *
 * Called from the Paystack webhook on a `refund.processed` or `charge.reversed`
 * event, and by an admin reversing an offline payment. Keyed on the payment
 * reference rather than the commission id, because that is what the gateway
 * sends and what a bank statement shows.
 */
export async function reverseCommissionForPayment(
  paymentReference: string,
  reason: string,
  adminUserId: string | null = null,
): Promise<{ ok: boolean; reversed: boolean; message?: string }> {
  const [commission] = await db
    .select({ id: affiliateCommissions.id })
    .from(affiliateCommissions)
    .innerJoin(payments, eq(payments.id, affiliateCommissions.paymentId))
    .where(eq(payments.reference, paymentReference))
    .limit(1);

  if (!commission) return { ok: true, reversed: false };

  const result = await reverseCommission(commission.id, adminUserId, reason);
  return { ...result, reversed: result.ok };
}

/* -------------------------------------------------------------------------- */
/*  Reading commissions                                                      */
/* -------------------------------------------------------------------------- */

/** A page of an affiliate's commissions, newest first. */
export async function commissionPage(
  affiliateId: string,
  options: { limit?: number; offset?: number; status?: string } = {},
) {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);

  const where = options.status
    ? and(
        eq(affiliateCommissions.affiliateId, affiliateId),
        eq(affiliateCommissions.status, options.status),
      )
    : eq(affiliateCommissions.affiliateId, affiliateId);

  return db
    .select({
      id: affiliateCommissions.id,
      amountSubunit: affiliateCommissions.amountSubunit,
      eligibleAmountSubunit: affiliateCommissions.eligibleAmountSubunit,
      rateBps: affiliateCommissions.rateBps,
      status: affiliateCommissions.status,
      source: affiliateCommissions.source,
      milestone: affiliateCommissions.milestone,
      createdAt: affiliateCommissions.createdAt,
      approvedAt: affiliateCommissions.approvedAt,
      reversalReason: affiliateCommissions.reversalReason,
      /**
       * The ENQUIRY REFERENCE, not the client's name or email.
       *
       * An affiliate is shown that a referral converted and what it earned,
       * but never who the client is or what they bought. That is a privacy
       * boundary, not an oversight: the client contracted with Altivance, not
       * with the person who shared a link.
       */
      enquiryRef: referralAttributions.enquiryRef,
    })
    .from(affiliateCommissions)
    .leftJoin(
      referralAttributions,
      eq(referralAttributions.id, affiliateCommissions.attributionId),
    )
    .where(where)
    .orderBy(sql`${affiliateCommissions.createdAt} DESC`)
    .limit(limit)
    .offset(offset);
}

export async function commissionCount(
  affiliateId: string,
  status?: string,
): Promise<number> {
  const where = status
    ? and(
        eq(affiliateCommissions.affiliateId, affiliateId),
        eq(affiliateCommissions.status, status),
      )
    : eq(affiliateCommissions.affiliateId, affiliateId);

  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(affiliateCommissions)
    .where(where);

  return row?.n ?? 0;
}

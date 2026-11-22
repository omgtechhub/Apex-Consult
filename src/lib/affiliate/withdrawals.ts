import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/db";
import { affiliateCommissions, affiliateWithdrawals, affiliates } from "@/db/schema";

import { MAX_WITHDRAWAL_SUBUNIT } from "./constants";
import { appendLedgerEntry, ledgerEntryExists, ledgerTotal } from "./ledger";
import { getAffiliateSettings } from "./settings";

/**
 * Withdrawals.
 * ----------------------------------------------------------------------------
 * Manual bank transfers, by design. The brief is explicit that no automated
 * payout service should be introduced, and for a programme at this volume a
 * human sending a transfer and typing the bank's reference back in is both
 * cheaper and more auditable than a Paystack Transfers integration — which
 * would need its own balance, its own webhook, and its own failure modes.
 *
 * The lifecycle:
 *
 *   requested  the affiliate asks. The ledger is debited HERE.
 *   approved   an admin agrees to pay it. No ledger movement — already held.
 *   paid       an admin has sent the transfer and recorded its reference.
 *              The commissions it settles are marked `paid`.
 *   rejected   an admin declines. The ledger is credited back.
 *   cancelled  the affiliate withdraws the request before review. Credited back.
 *
 * THE CONCURRENCY PROBLEM, AND HOW IT IS SOLVED
 *
 * An affiliate with ₦10,000 available who double-clicks "Request" fires two
 * identical requests. Both read a ₦10,000 balance, both see it as sufficient,
 * and both insert — ₦20,000 requested against ₦10,000 earned. No amount of
 * application-level checking fixes this, because the check and the write are
 * two separate statements.
 *
 * The fix is `SELECT … FOR UPDATE` on the affiliate's own row at the top of
 * the transaction. Postgres makes the second transaction wait at that line
 * until the first commits, so by the time it reads the balance the first
 * request's debit is already in the ledger and it correctly sees ₦0 available.
 * The affiliate row is used as the lock because it is the natural one-row-per-
 * affiliate serialisation point; nothing about the row itself is modified.
 */

export type WithdrawalOutcome =
  | { state: "requested"; withdrawalId: string; amountSubunit: number }
  | { state: "rejected"; reason: "below-minimum"; minimumSubunit: number }
  | { state: "rejected"; reason: "insufficient-funds"; availableSubunit: number }
  | { state: "rejected"; reason: "no-bank-details" }
  | { state: "rejected"; reason: "not-approved" }
  | { state: "rejected"; reason: "already-pending"; withdrawalId: string }
  | { state: "rejected"; reason: "implausible-amount" };

/* -------------------------------------------------------------------------- */
/*  Requesting                                                               */
/* -------------------------------------------------------------------------- */

export async function requestWithdrawal(
  affiliateId: string,
  amountSubunit: number,
): Promise<WithdrawalOutcome> {
  if (!Number.isInteger(amountSubunit) || amountSubunit <= 0) {
    return { state: "rejected", reason: "implausible-amount" };
  }

  if (amountSubunit > MAX_WITHDRAWAL_SUBUNIT) {
    return { state: "rejected", reason: "implausible-amount" };
  }

  const settings = await getAffiliateSettings();

  if (amountSubunit < settings.minWithdrawalSubunit) {
    return {
      state: "rejected",
      reason: "below-minimum",
      minimumSubunit: settings.minWithdrawalSubunit,
    };
  }

  return db.transaction(async (tx) => {
    /**
     * The lock. Everything after this line, for this affiliate, is serialised.
     *
     * `.for("update")` emits `SELECT … FOR UPDATE`, which takes a row-level
     * write lock held until the transaction ends. A concurrent request for the
     * same affiliate blocks here rather than racing past.
     */
    const [affiliate] = await tx
      .select({
        id: affiliates.id,
        status: affiliates.status,
        bankName: affiliates.bankName,
        bankAccountName: affiliates.bankAccountName,
        bankAccountNumber: affiliates.bankAccountNumber,
      })
      .from(affiliates)
      .where(eq(affiliates.id, affiliateId))
      .limit(1)
      .for("update");

    if (!affiliate || affiliate.status !== "approved") {
      return { state: "rejected", reason: "not-approved" } as const;
    }

    // Bank details are required before a request, not before a payout: an
    // approved request with nowhere to send the money wastes an admin's review.
    if (!affiliate.bankName || !affiliate.bankAccountName || !affiliate.bankAccountNumber) {
      return { state: "rejected", reason: "no-bank-details" } as const;
    }

    /**
     * One open request at a time.
     *
     * Not a correctness requirement — the ledger already prevents overdrawing —
     * but an operational one. A queue of six small requests from one affiliate
     * is six transfers and six sets of bank charges for the same money.
     */
    const [open] = await tx
      .select({ id: affiliateWithdrawals.id })
      .from(affiliateWithdrawals)
      .where(
        and(
          eq(affiliateWithdrawals.affiliateId, affiliateId),
          sql`${affiliateWithdrawals.status} IN ('requested', 'approved')`,
        ),
      )
      .limit(1);

    if (open) {
      return { state: "rejected", reason: "already-pending", withdrawalId: open.id } as const;
    }

    // Read AFTER the lock, so this reflects every committed debit.
    const available = await ledgerTotal(affiliateId, tx);

    if (amountSubunit > available) {
      return {
        state: "rejected",
        reason: "insufficient-funds",
        availableSubunit: available,
      } as const;
    }

    const [withdrawal] = await tx
      .insert(affiliateWithdrawals)
      .values({
        affiliateId,
        amountSubunit,
        status: "requested",
        // Snapshotted, not joined. See the column comments in the schema.
        bankName: affiliate.bankName,
        bankAccountName: affiliate.bankAccountName,
        bankAccountNumber: affiliate.bankAccountNumber,
      })
      .returning({ id: affiliateWithdrawals.id });

    if (!withdrawal) {
      throw new Error("Could not create the withdrawal request");
    }

    // The hold. Debited at REQUEST time — this is what the lock protects.
    await appendLedgerEntry(
      {
        affiliateId,
        entryType: "withdrawal-hold",
        amountSubunit: -amountSubunit,
        sourceType: "withdrawal",
        sourceId: withdrawal.id,
        note: "Withdrawal requested",
      },
      tx,
    );

    return { state: "requested", withdrawalId: withdrawal.id, amountSubunit } as const;
  });
}

/* -------------------------------------------------------------------------- */
/*  Admin review                                                             */
/* -------------------------------------------------------------------------- */

/** Approves a request for payment. No money moves yet; no ledger movement. */
export async function approveWithdrawal(
  withdrawalId: string,
  adminUserId: string,
  adminNote?: string | null,
): Promise<{ ok: boolean; message?: string }> {
  const updated = await db
    .update(affiliateWithdrawals)
    .set({
      status: "approved",
      reviewedBy: adminUserId,
      reviewedAt: new Date(),
      adminNote: adminNote?.slice(0, 2000) ?? null,
      updatedAt: new Date(),
    })
    // The status predicate serialises two admins clicking at once.
    .where(
      and(eq(affiliateWithdrawals.id, withdrawalId), eq(affiliateWithdrawals.status, "requested")),
    )
    .returning({ id: affiliateWithdrawals.id });

  if (!updated[0]) {
    return { ok: false, message: "That request is no longer awaiting approval." };
  }

  return { ok: true };
}

/**
 * Rejects a request and returns the held money to the balance.
 *
 * The credit back is a NEW ledger entry, not a deletion of the hold. Both
 * entries stay visible, so the history shows that a request was made and
 * declined — which is what an affiliate asking "where did my ₦10,000 go?"
 * needs to see.
 */
export async function rejectWithdrawal(
  withdrawalId: string,
  adminUserId: string,
  reason: string,
): Promise<{ ok: boolean; message?: string }> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(affiliateWithdrawals)
      .set({
        status: "rejected",
        reviewedBy: adminUserId,
        reviewedAt: new Date(),
        rejectionReason: reason.slice(0, 1000),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(affiliateWithdrawals.id, withdrawalId),
          sql`${affiliateWithdrawals.status} IN ('requested', 'approved')`,
        ),
      )
      .returning({
        id: affiliateWithdrawals.id,
        affiliateId: affiliateWithdrawals.affiliateId,
        amountSubunit: affiliateWithdrawals.amountSubunit,
      });

    const row = updated[0];
    if (!row) return { ok: false, message: "That request cannot be rejected." };

    if (!(await ledgerEntryExists("withdrawal", row.id, "withdrawal-release", tx))) {
      await appendLedgerEntry(
        {
          affiliateId: row.affiliateId,
          entryType: "withdrawal-release",
          amountSubunit: row.amountSubunit,
          sourceType: "withdrawal",
          sourceId: row.id,
          note: `Request rejected · ${reason.slice(0, 200)}`,
          createdBy: adminUserId,
        },
        tx,
      );
    }

    return { ok: true };
  });
}

/**
 * Records a completed bank transfer.
 *
 * No ledger entry: the money left the balance when the request was made. What
 * this does is close the loop on the commissions the transfer settles, moving
 * them from `approved` to `paid` and stamping them with the withdrawal id so
 * the question "which commissions did that ₦12,400 cover?" has an answer.
 *
 * Oldest first, up to the withdrawal amount. FIFO rather than any cleverer
 * matching because it is the rule an affiliate can verify themselves from
 * their own commission list.
 */
export async function markWithdrawalPaid(
  withdrawalId: string,
  adminUserId: string,
  transferReference: string,
): Promise<{ ok: boolean; message?: string; settledCount?: number }> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(affiliateWithdrawals)
      .set({
        status: "paid",
        paidBy: adminUserId,
        paidAt: new Date(),
        transferReference: transferReference.slice(0, 100),
        updatedAt: new Date(),
      })
      .where(
        and(eq(affiliateWithdrawals.id, withdrawalId), eq(affiliateWithdrawals.status, "approved")),
      )
      .returning({
        id: affiliateWithdrawals.id,
        affiliateId: affiliateWithdrawals.affiliateId,
        amountSubunit: affiliateWithdrawals.amountSubunit,
      });

    const row = updated[0];

    if (!row) {
      return { ok: false, message: "Approve the request before recording a transfer." };
    }

    const candidates = await tx
      .select({
        id: affiliateCommissions.id,
        amountSubunit: affiliateCommissions.amountSubunit,
      })
      .from(affiliateCommissions)
      .where(
        and(
          eq(affiliateCommissions.affiliateId, row.affiliateId),
          eq(affiliateCommissions.status, "approved"),
        ),
      )
      .orderBy(sql`${affiliateCommissions.createdAt} ASC`);

    let remaining = row.amountSubunit;
    const settled: string[] = [];

    for (const commission of candidates) {
      if (commission.amountSubunit > remaining) break;
      remaining -= commission.amountSubunit;
      settled.push(commission.id);
    }

    if (settled.length > 0) {
      await tx
        .update(affiliateCommissions)
        .set({ status: "paid", withdrawalId: row.id, updatedAt: new Date() })
        .where(inArray(affiliateCommissions.id, settled));
    }

    return { ok: true, settledCount: settled.length };
  });
}

/** The affiliate cancelling their own request before anyone reviews it. */
export async function cancelWithdrawal(
  withdrawalId: string,
  affiliateId: string,
): Promise<{ ok: boolean; message?: string }> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(affiliateWithdrawals)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(
        and(
          eq(affiliateWithdrawals.id, withdrawalId),
          // Scoped to the owner, so a guessed id cannot cancel someone else's.
          eq(affiliateWithdrawals.affiliateId, affiliateId),
          // Only before review. Once approved, an admin may already be at the
          // bank, and cancelling under them would release money about to be sent.
          eq(affiliateWithdrawals.status, "requested"),
        ),
      )
      .returning({
        id: affiliateWithdrawals.id,
        amountSubunit: affiliateWithdrawals.amountSubunit,
      });

    const row = updated[0];
    if (!row) return { ok: false, message: "That request can no longer be cancelled." };

    if (!(await ledgerEntryExists("withdrawal", row.id, "withdrawal-release", tx))) {
      await appendLedgerEntry(
        {
          affiliateId,
          entryType: "withdrawal-release",
          amountSubunit: row.amountSubunit,
          sourceType: "withdrawal",
          sourceId: row.id,
          note: "Cancelled by the affiliate",
        },
        tx,
      );
    }

    return { ok: true };
  });
}

/* -------------------------------------------------------------------------- */
/*  Reading                                                                  */
/* -------------------------------------------------------------------------- */

export async function withdrawalPage(
  affiliateId: string,
  options: { limit?: number; offset?: number } = {},
) {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);

  return db
    .select({
      id: affiliateWithdrawals.id,
      amountSubunit: affiliateWithdrawals.amountSubunit,
      status: affiliateWithdrawals.status,
      bankName: affiliateWithdrawals.bankName,
      bankAccountNumber: affiliateWithdrawals.bankAccountNumber,
      requestedAt: affiliateWithdrawals.requestedAt,
      reviewedAt: affiliateWithdrawals.reviewedAt,
      rejectionReason: affiliateWithdrawals.rejectionReason,
      paidAt: affiliateWithdrawals.paidAt,
      transferReference: affiliateWithdrawals.transferReference,
    })
    .from(affiliateWithdrawals)
    .where(eq(affiliateWithdrawals.affiliateId, affiliateId))
    .orderBy(sql`${affiliateWithdrawals.requestedAt} DESC`)
    .limit(limit)
    .offset(offset);
}

/** The affiliate's current open request, if any. Drives the dashboard notice. */
export async function openWithdrawal(affiliateId: string) {
  const [row] = await db
    .select({
      id: affiliateWithdrawals.id,
      amountSubunit: affiliateWithdrawals.amountSubunit,
      status: affiliateWithdrawals.status,
      requestedAt: affiliateWithdrawals.requestedAt,
    })
    .from(affiliateWithdrawals)
    .where(
      and(
        eq(affiliateWithdrawals.affiliateId, affiliateId),
        sql`${affiliateWithdrawals.status} IN ('requested', 'approved')`,
      ),
    )
    .limit(1);

  return row ?? null;
}

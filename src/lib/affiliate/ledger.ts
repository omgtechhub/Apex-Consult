import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import {
  affiliateCommissions,
  affiliateLedger,
  affiliateWithdrawals,
} from "@/db/schema";

/**
 * The affiliate ledger.
 * ----------------------------------------------------------------------------
 * APPEND-ONLY, and the single source of truth for "how much can this person
 * withdraw right now?".
 *
 * There is deliberately no `balance` column anywhere in the schema. A cached
 * balance has to be kept in step with every commission approval, every
 * reversal, every withdrawal request and every rejection — and the first time
 * one of those paths misses an update, the cached figure and the history
 * disagree with no way to tell which is right. `SUM(amount_subunit)` cannot
 * drift from the entries it sums.
 *
 * THE SIGN CONVENTION
 *
 *   positive  credits the affiliate  (an approved commission)
 *   negative  debits them            (a withdrawal, a reversal)
 *
 * THE ONE NON-OBVIOUS RULE: a withdrawal is debited the moment it is
 * REQUESTED, not when it is paid. That is what makes "request ₦10,000 twice in
 * the same second" impossible — the first request has already spent the
 * balance by the time the second one reads it. A rejection credits the money
 * back with a second entry rather than deleting the first, so the attempt
 * stays visible in the history.
 */

/** Anything that can run a query — `db`, or a transaction handle inside one. */
type Executor = Pick<typeof db, "select" | "insert" | "update">;

/* -------------------------------------------------------------------------- */
/*  Balances                                                                 */
/* -------------------------------------------------------------------------- */

export type AffiliateBalance = {
  /** Withdrawable now: the ledger sum. Never negative in normal operation. */
  availableSubunit: number;
  /** Earned but not yet approved by an admin. Not withdrawable. */
  pendingSubunit: number;
  /** Lifetime approved commission, before any withdrawal. */
  lifetimeEarnedSubunit: number;
  /** Already transferred out. */
  withdrawnSubunit: number;
  /** Requested or approved, awaiting a transfer — already held off `available`. */
  inFlightSubunit: number;
  /** Commissions reversed after approval, e.g. a refunded payment. */
  reversedSubunit: number;
};

/**
 * Every figure the dashboard shows, in one round trip.
 *
 * Four aggregates across three tables, issued as a single statement rather
 * than four awaits. The dashboard is the page an affiliate reloads most, and
 * `Promise.all` of four queries is four network round trips to Neon — which on
 * a cold serverless connection is the difference between a fast page and a
 * noticeably slow one.
 *
 * `COALESCE(..., 0)` on each: `SUM` over no rows is NULL, not zero, and a new
 * affiliate has no rows anywhere. Without it the dashboard renders `NaN`.
 */
export async function affiliateBalance(
  affiliateId: string,
): Promise<AffiliateBalance> {
  /**
   * Issued through `db.execute` rather than the query builder.
   *
   * Six correlated scalar subqueries with no driving table is not something
   * `select().from()` can express — it needs a FROM — and six separate builder
   * queries would be six round trips. Raw SQL through the driver is the honest
   * way to say "one statement, six numbers".
   *
   * `affiliateId` is still a BOUND PARAMETER, not interpolated: the `sql`
   * template tag emits `$1` and hands the value to the driver separately, so
   * this is not a SQL-injection surface even though it reads like string
   * concatenation.
   */
  const result = await db.execute<{
    available: number;
    pending: number;
    lifetime: number;
    reversed: number;
    withdrawn: number;
    in_flight: number;
  }>(sql`
    SELECT
      COALESCE((SELECT SUM(amount_subunit) FROM affiliate_ledger
                WHERE affiliate_id = ${affiliateId}), 0)::int AS available,
      COALESCE((SELECT SUM(amount_subunit) FROM affiliate_commissions
                WHERE affiliate_id = ${affiliateId} AND status = 'pending'), 0)::int AS pending,
      COALESCE((SELECT SUM(amount_subunit) FROM affiliate_commissions
                WHERE affiliate_id = ${affiliateId} AND status IN ('approved','paid')), 0)::int AS lifetime,
      COALESCE((SELECT SUM(amount_subunit) FROM affiliate_commissions
                WHERE affiliate_id = ${affiliateId} AND status = 'reversed'), 0)::int AS reversed,
      COALESCE((SELECT SUM(amount_subunit) FROM affiliate_withdrawals
                WHERE affiliate_id = ${affiliateId} AND status = 'paid'), 0)::int AS withdrawn,
      COALESCE((SELECT SUM(amount_subunit) FROM affiliate_withdrawals
                WHERE affiliate_id = ${affiliateId} AND status IN ('requested','approved')), 0)::int AS in_flight
  `);

  const row = result.rows[0];

  return {
    availableSubunit: row?.available ?? 0,
    pendingSubunit: row?.pending ?? 0,
    lifetimeEarnedSubunit: row?.lifetime ?? 0,
    reversedSubunit: row?.reversed ?? 0,
    withdrawnSubunit: row?.withdrawn ?? 0,
    inFlightSubunit: row?.in_flight ?? 0,
  };
}

/**
 * The ledger sum alone, for use inside a transaction that has already locked
 * the affiliate row. Cheaper than the full balance when only one number is
 * being checked.
 */
export async function ledgerTotal(
  affiliateId: string,
  executor: Executor = db,
): Promise<number> {
  const [row] = await executor
    .select({ total: sql<number>`COALESCE(SUM(${affiliateLedger.amountSubunit}), 0)::int` })
    .from(affiliateLedger)
    .where(eq(affiliateLedger.affiliateId, affiliateId));

  return row?.total ?? 0;
}

/* -------------------------------------------------------------------------- */
/*  Writing entries                                                          */
/* -------------------------------------------------------------------------- */

export type LedgerEntryType =
  | "commission"
  | "commission-reversal"
  | "withdrawal-hold"
  | "withdrawal-release"
  | "adjustment";

/**
 * Appends one entry.
 *
 * Takes an `executor` so callers can pass a transaction handle: every financial
 * operation in this module writes its ledger entry and its state change inside
 * ONE transaction, so there is no window in which a commission is marked
 * approved but the money has not been credited.
 */
export async function appendLedgerEntry(
  entry: {
    affiliateId: string;
    entryType: LedgerEntryType;
    /** SIGNED kobo. Positive credits, negative debits. */
    amountSubunit: number;
    sourceType: "commission" | "withdrawal" | "manual";
    sourceId?: string | null;
    note?: string | null;
    createdBy?: string | null;
  },
  executor: Executor = db,
): Promise<void> {
  if (!Number.isInteger(entry.amountSubunit) || entry.amountSubunit === 0) {
    throw new RangeError(
      `A ledger entry must be a non-zero integer of kobo, received ${entry.amountSubunit}`,
    );
  }

  await executor.insert(affiliateLedger).values({
    affiliateId: entry.affiliateId,
    entryType: entry.entryType,
    amountSubunit: entry.amountSubunit,
    sourceType: entry.sourceType,
    sourceId: entry.sourceId ?? null,
    note: entry.note ?? null,
    createdBy: entry.createdBy ?? null,
  });
}

/**
 * True when an entry already exists for this source.
 *
 * The idempotency check for ledger writes. Used before crediting an approved
 * commission, so approving the same commission twice — a double-clicked
 * button, a retried form post — credits it once. The commission's own status
 * transition is the primary guard; this is the belt to its braces, and it is
 * cheap because `affiliate_ledger_source_idx` covers exactly this predicate.
 */
export async function ledgerEntryExists(
  sourceType: "commission" | "withdrawal" | "manual",
  sourceId: string,
  entryType: LedgerEntryType,
  executor: Executor = db,
): Promise<boolean> {
  const [row] = await executor
    .select({ id: affiliateLedger.id })
    .from(affiliateLedger)
    .where(
      and(
        eq(affiliateLedger.sourceType, sourceType),
        eq(affiliateLedger.sourceId, sourceId),
        eq(affiliateLedger.entryType, entryType),
      ),
    )
    .limit(1);

  return !!row;
}

/* -------------------------------------------------------------------------- */
/*  Reading the ledger                                                       */
/* -------------------------------------------------------------------------- */

/**
 * A page of ledger entries, newest first, with a running balance.
 *
 * The running balance is computed in SQL with a window function rather than in
 * JavaScript, because a page of entries cannot know the balance before the
 * page began without summing everything older — which is exactly what
 * `SUM(...) OVER (ORDER BY id)` does, in the same scan.
 */
export async function ledgerPage(
  affiliateId: string,
  options: { limit?: number; offset?: number } = {},
) {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);

  return db
    .select({
      id: affiliateLedger.id,
      entryType: affiliateLedger.entryType,
      amountSubunit: affiliateLedger.amountSubunit,
      sourceType: affiliateLedger.sourceType,
      sourceId: affiliateLedger.sourceId,
      note: affiliateLedger.note,
      createdAt: affiliateLedger.createdAt,
      balanceAfter: sql<number>`SUM(${affiliateLedger.amountSubunit}) OVER (
        ORDER BY ${affiliateLedger.id}
      )::int`,
    })
    .from(affiliateLedger)
    .where(eq(affiliateLedger.affiliateId, affiliateId))
    .orderBy(sql`${affiliateLedger.id} DESC`)
    .limit(limit)
    .offset(offset);
}

/** Totals across the whole programme, for the admin overview. */
export async function programmeTotals() {
  const [row] = await db
    .select({
      pendingCommission: sql<number>`COALESCE(SUM(CASE WHEN ${affiliateCommissions.status} = 'pending' THEN ${affiliateCommissions.amountSubunit} ELSE 0 END), 0)::int`,
      approvedCommission: sql<number>`COALESCE(SUM(CASE WHEN ${affiliateCommissions.status} = 'approved' THEN ${affiliateCommissions.amountSubunit} ELSE 0 END), 0)::int`,
      paidCommission: sql<number>`COALESCE(SUM(CASE WHEN ${affiliateCommissions.status} = 'paid' THEN ${affiliateCommissions.amountSubunit} ELSE 0 END), 0)::int`,
      reversedCommission: sql<number>`COALESCE(SUM(CASE WHEN ${affiliateCommissions.status} = 'reversed' THEN ${affiliateCommissions.amountSubunit} ELSE 0 END), 0)::int`,
      eligibleRevenue: sql<number>`COALESCE(SUM(CASE WHEN ${affiliateCommissions.status} <> 'reversed' THEN ${affiliateCommissions.eligibleAmountSubunit} ELSE 0 END), 0)::int`,
      commissionCount: sql<number>`COUNT(*)::int`,
    })
    .from(affiliateCommissions);

  const [withdrawals] = await db
    .select({
      requested: sql<number>`COALESCE(SUM(CASE WHEN ${affiliateWithdrawals.status} = 'requested' THEN ${affiliateWithdrawals.amountSubunit} ELSE 0 END), 0)::int`,
      requestedCount: sql<number>`COUNT(CASE WHEN ${affiliateWithdrawals.status} = 'requested' THEN 1 END)::int`,
      paid: sql<number>`COALESCE(SUM(CASE WHEN ${affiliateWithdrawals.status} = 'paid' THEN ${affiliateWithdrawals.amountSubunit} ELSE 0 END), 0)::int`,
    })
    .from(affiliateWithdrawals);

  return {
    pendingCommission: row?.pendingCommission ?? 0,
    approvedCommission: row?.approvedCommission ?? 0,
    paidCommission: row?.paidCommission ?? 0,
    reversedCommission: row?.reversedCommission ?? 0,
    eligibleRevenue: row?.eligibleRevenue ?? 0,
    commissionCount: row?.commissionCount ?? 0,
    withdrawalsRequested: withdrawals?.requested ?? 0,
    withdrawalsRequestedCount: withdrawals?.requestedCount ?? 0,
    withdrawalsPaid: withdrawals?.paid ?? 0,
  };
}

import "server-only";

import { and, desc, eq, ilike, or, sql } from "drizzle-orm";

import { db } from "@/db";
import {
  activityLog,
  affiliateCommissions,
  affiliateWithdrawals,
  affiliates,
  payments,
  referralAttributions,
  referralClicks,
  users,
} from "@/db/schema";

import { MAX_COMMISSION_BPS, MIN_COMMISSION_BPS, type AffiliateStatus } from "./constants";
import { revokeAffiliateSessions } from "./auth";

/**
 * Admin-side reads and state changes for the affiliate programme.
 * ----------------------------------------------------------------------------
 * Authorisation is NOT performed in this module. Every function here assumes
 * its caller has already asked `can(user, …)` and takes the acting staff id as
 * an argument. That is deliberate: a permission check buried in a data-access
 * function is a check nobody can see at the call site, and the one call site
 * that forgets to pass through the right user is invisible.
 *
 * Every state change writes to `activity_log`, the table the existing admin
 * area already uses for "who did what, when, against which record". An
 * affiliate programme is the part of this application where that question has
 * money attached to it.
 */

/* -------------------------------------------------------------------------- */
/*  Listing                                                                  */
/* -------------------------------------------------------------------------- */

export type AffiliateListRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  referralCode: string;
  status: string;
  commissionRateBps: number | null;
  createdAt: Date | null;
  clicks: number;
  leads: number;
  conversions: number;
  earnedSubunit: number;
  pendingSubunit: number;
  availableSubunit: number;
};

/**
 * The affiliate list with its performance figures.
 *
 * Correlated subqueries rather than five LEFT JOINs with GROUP BY. Joining
 * clicks, attributions, commissions and the ledger in one query multiplies the
 * rows together — an affiliate with 40 clicks and 3 commissions produces 120
 * rows, and every SUM is then wrong by a factor nobody notices until the
 * numbers are large. Subqueries each aggregate independently and cannot
 * interfere; each is index-covered, and this page shows at most 50 rows.
 */
export async function listAffiliates(options: {
  status?: AffiliateStatus | "all";
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<AffiliateListRow[]> {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);

  const filters = [];

  if (options.status && options.status !== "all") {
    filters.push(eq(affiliates.status, options.status));
  }

  if (options.search?.trim()) {
    const term = `%${options.search.trim()}%`;
    // `ilike` is Postgres case-insensitive LIKE. Parameterised by Drizzle, so
    // a search for `%' OR 1=1--` is a search for that literal string.
    filters.push(
      or(
        ilike(affiliates.name, term),
        ilike(affiliates.email, term),
        ilike(affiliates.referralCode, term),
      )!,
    );
  }

  return db
    .select({
      id: affiliates.id,
      name: affiliates.name,
      email: affiliates.email,
      phone: affiliates.phone,
      referralCode: affiliates.referralCode,
      status: affiliates.status,
      commissionRateBps: affiliates.commissionRateBps,
      createdAt: affiliates.createdAt,
      clicks: sql<number>`(
        SELECT COUNT(*) FROM referral_clicks rc WHERE rc.affiliate_id = ${affiliates.id}
      )::int`,
      leads: sql<number>`(
        SELECT COUNT(*) FROM referral_attributions ra WHERE ra.affiliate_id = ${affiliates.id}
      )::int`,
      conversions: sql<number>`(
        SELECT COUNT(*) FROM referral_attributions ra
        WHERE ra.affiliate_id = ${affiliates.id} AND ra.converted_at IS NOT NULL
      )::int`,
      earnedSubunit: sql<number>`COALESCE((
        SELECT SUM(c.amount_subunit) FROM affiliate_commissions c
        WHERE c.affiliate_id = ${affiliates.id} AND c.status IN ('approved','paid')
      ), 0)::int`,
      pendingSubunit: sql<number>`COALESCE((
        SELECT SUM(c.amount_subunit) FROM affiliate_commissions c
        WHERE c.affiliate_id = ${affiliates.id} AND c.status = 'pending'
      ), 0)::int`,
      availableSubunit: sql<number>`COALESCE((
        SELECT SUM(l.amount_subunit) FROM affiliate_ledger l
        WHERE l.affiliate_id = ${affiliates.id}
      ), 0)::int`,
    })
    .from(affiliates)
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(desc(affiliates.createdAt))
    .limit(limit)
    .offset(offset);
}

export async function affiliateStatusCounts() {
  const rows = await db
    .select({ status: affiliates.status, n: sql<number>`count(*)::int` })
    .from(affiliates)
    .groupBy(affiliates.status);

  const counts: Record<string, number> = {
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
  };

  for (const row of rows) counts[row.status] = row.n;
  counts.all = rows.reduce((sum, row) => sum + row.n, 0);

  return counts;
}

/** One affiliate's full record, including the application answers. */
export async function getAffiliateById(id: string) {
  const [row] = await db
    .select({
      id: affiliates.id,
      name: affiliates.name,
      email: affiliates.email,
      phone: affiliates.phone,
      referralCode: affiliates.referralCode,
      status: affiliates.status,
      commissionRateBps: affiliates.commissionRateBps,
      audience: affiliates.audience,
      promotionPlan: affiliates.promotionPlan,
      website: affiliates.website,
      bankName: affiliates.bankName,
      bankAccountName: affiliates.bankAccountName,
      bankAccountNumber: affiliates.bankAccountNumber,
      adminNote: affiliates.adminNote,
      statusReason: affiliates.statusReason,
      termsAcceptedAt: affiliates.termsAcceptedAt,
      lastLoginAt: affiliates.lastLoginAt,
      reviewedAt: affiliates.reviewedAt,
      /**
       * Null alongside a set `reviewedAt` is the signature of an automated
       * decision: `setAffiliateStatus()` always records the acting staff id,
       * so no human approval can produce that pair. Selected explicitly so
       * the detail screen can say who decided without a dedicated column.
       */
      reviewedBy: affiliates.reviewedBy,
      createdAt: affiliates.createdAt,
      reviewerName: users.name,
    })
    .from(affiliates)
    .leftJoin(users, eq(users.id, affiliates.reviewedBy))
    .where(eq(affiliates.id, id))
    .limit(1);

  return row ?? null;
}

/* -------------------------------------------------------------------------- */
/*  Status changes                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Approve, reject or suspend an affiliate.
 *
 * Sessions are revoked on anything but an approval. Without that, a suspended
 * affiliate keeps a working dashboard for up to 30 days — every money path
 * re-checks the status, so nothing is actually payable, but leaving a live
 * session on a revoked account is a trap for whichever future code path
 * forgets to check.
 */
export async function setAffiliateStatus(
  affiliateId: string,
  status: AffiliateStatus,
  adminUserId: string,
  reason?: string | null,
): Promise<{ ok: boolean; message?: string }> {
  const [updated] = await db
    .update(affiliates)
    .set({
      status,
      // Shown to the affiliate on their status screen, so a rejection or
      // suspension is explained rather than mysterious.
      statusReason: reason?.slice(0, 1000) ?? null,
      reviewedBy: adminUserId,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(affiliates.id, affiliateId))
    .returning({ id: affiliates.id, email: affiliates.email, code: affiliates.referralCode });

  if (!updated) return { ok: false, message: "That affiliate no longer exists." };

  if (status !== "approved") {
    await revokeAffiliateSessions(affiliateId);
  }

  await db.insert(activityLog).values({
    userId: adminUserId,
    action: `set an affiliate to ${status}`,
    entityType: "affiliate",
    entityId: affiliateId,
    detail: `${updated.code} · ${updated.email}${reason ? ` · ${reason.slice(0, 200)}` : ""}`,
  });

  return { ok: true };
}

/**
 * Sets a bespoke commission rate, or clears it back to the programme default.
 *
 * Bounded to 0–50% at this boundary as well as in the form, because a rate is
 * a multiplier on every future payment and a mistyped `10000` would be a 100%
 * commission on every sale that affiliate refers.
 *
 * Existing commissions are untouched: each one snapshotted its own rate when
 * it was created, so a change here applies only from now on. That is the
 * behaviour an affiliate is owed — a rate cut cannot retroactively reduce
 * money already earned.
 */
export async function setCommissionRate(
  affiliateId: string,
  rateBps: number | null,
  adminUserId: string,
): Promise<{ ok: boolean; message?: string }> {
  if (rateBps !== null) {
    if (!Number.isInteger(rateBps) || rateBps < MIN_COMMISSION_BPS || rateBps > MAX_COMMISSION_BPS) {
      return {
        ok: false,
        message: `A commission rate must be between ${MIN_COMMISSION_BPS / 100}% and ${MAX_COMMISSION_BPS / 100}%.`,
      };
    }
  }

  const [updated] = await db
    .update(affiliates)
    .set({ commissionRateBps: rateBps, updatedAt: new Date() })
    .where(eq(affiliates.id, affiliateId))
    .returning({ code: affiliates.referralCode });

  if (!updated) return { ok: false, message: "That affiliate no longer exists." };

  await db.insert(activityLog).values({
    userId: adminUserId,
    action: "changed an affiliate commission rate",
    entityType: "affiliate",
    entityId: affiliateId,
    detail: `${updated.code} · ${rateBps === null ? "reset to programme default" : `${rateBps / 100}%`}`,
  });

  return { ok: true };
}

/** A staff-only note on the affiliate's record. Never shown to them. */
export async function setAffiliateNote(
  affiliateId: string,
  note: string,
  adminUserId: string,
): Promise<{ ok: boolean }> {
  await db
    .update(affiliates)
    .set({ adminNote: note.slice(0, 4000) || null, updatedAt: new Date() })
    .where(eq(affiliates.id, affiliateId));

  await db.insert(activityLog).values({
    userId: adminUserId,
    action: "updated an affiliate note",
    entityType: "affiliate",
    entityId: affiliateId,
  });

  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/*  Referrals and leads                                                      */
/* -------------------------------------------------------------------------- */

/**
 * The referred leads for one affiliate, or across the programme.
 *
 * Unlike the affiliate's own view, this one includes the client's name, email
 * and phone — the admin needs them to link an enquiry to a client. The
 * affiliate never sees them; see the note on `commissionPage()`.
 */
export async function listReferrals(options: {
  affiliateId?: string;
  limit?: number;
  offset?: number;
  convertedOnly?: boolean;
}) {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);

  const filters = [];
  if (options.affiliateId) {
    filters.push(eq(referralAttributions.affiliateId, options.affiliateId));
  }
  if (options.convertedOnly) {
    filters.push(sql`${referralAttributions.convertedAt} IS NOT NULL`);
  }

  return db
    .select({
      id: referralAttributions.id,
      enquiryRef: referralAttributions.enquiryRef,
      affiliateId: referralAttributions.affiliateId,
      affiliateName: affiliates.name,
      affiliateCode: affiliates.referralCode,
      clientName: referralAttributions.clientName,
      clientEmail: referralAttributions.clientEmail,
      clientPhone: referralAttributions.clientPhone,
      clientId: referralAttributions.clientId,
      landingPath: referralAttributions.landingPath,
      referrerHost: referralAttributions.referrerHost,
      clickCount: referralAttributions.clickCount,
      whatsappClicks: referralAttributions.whatsappClicks,
      lastEnquiryAt: referralAttributions.lastEnquiryAt,
      lastEnquiryChannel: referralAttributions.lastEnquiryChannel,
      status: referralAttributions.status,
      convertedAt: referralAttributions.convertedAt,
      expiresAt: referralAttributions.expiresAt,
      adminNote: referralAttributions.adminNote,
      createdAt: referralAttributions.createdAt,
      /** How much verified money this lead has produced, in kobo. */
      revenueSubunit: sql<number>`COALESCE((
        SELECT SUM(p.amount_subunit) FROM payments p
        WHERE p.referral_attribution_id = ${referralAttributions.id}
          AND p.status = 'success'
      ), 0)::int`,
      paymentCount: sql<number>`(
        SELECT COUNT(*) FROM payments p
        WHERE p.referral_attribution_id = ${referralAttributions.id}
          AND p.status = 'success'
      )::int`,
    })
    .from(referralAttributions)
    .innerJoin(affiliates, eq(affiliates.id, referralAttributions.affiliateId))
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(desc(referralAttributions.createdAt))
    .limit(limit)
    .offset(offset);
}

/** Links a referred enquiry to a client record and/or corrects its details. */
export async function linkEnquiryToClient(options: {
  attributionId: string;
  clientEmail?: string | null;
  clientName?: string | null;
  clientPhone?: string | null;
  clientId?: string | null;
  adminNote?: string | null;
  adminUserId: string;
}): Promise<{ ok: boolean }> {
  await db
    .update(referralAttributions)
    .set({
      // Admin values OVERWRITE, where the automatic capture only fills blanks.
      // A human correcting a typo must win over whatever a form captured.
      ...(options.clientEmail !== undefined
        ? { clientEmail: options.clientEmail?.trim().toLowerCase() || null }
        : {}),
      ...(options.clientName !== undefined ? { clientName: options.clientName || null } : {}),
      ...(options.clientPhone !== undefined ? { clientPhone: options.clientPhone || null } : {}),
      ...(options.clientId !== undefined ? { clientId: options.clientId || null } : {}),
      ...(options.adminNote !== undefined
        ? { adminNote: options.adminNote?.slice(0, 2000) || null }
        : {}),
      linkedBy: options.adminUserId,
      linkedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(referralAttributions.id, options.attributionId));

  await db.insert(activityLog).values({
    userId: options.adminUserId,
    action: "linked a referred enquiry to a client",
    entityType: "referral",
    entityId: options.attributionId,
    detail: options.clientEmail ?? null,
  });

  return { ok: true };
}

/* -------------------------------------------------------------------------- */
/*  Commissions and withdrawals, programme-wide                              */
/* -------------------------------------------------------------------------- */

export async function listCommissions(options: {
  status?: string;
  affiliateId?: string;
  limit?: number;
  offset?: number;
}) {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);

  const filters = [];
  if (options.status) filters.push(eq(affiliateCommissions.status, options.status));
  if (options.affiliateId) {
    filters.push(eq(affiliateCommissions.affiliateId, options.affiliateId));
  }

  return db
    .select({
      id: affiliateCommissions.id,
      affiliateId: affiliateCommissions.affiliateId,
      affiliateName: affiliates.name,
      affiliateCode: affiliates.referralCode,
      amountSubunit: affiliateCommissions.amountSubunit,
      eligibleAmountSubunit: affiliateCommissions.eligibleAmountSubunit,
      rateBps: affiliateCommissions.rateBps,
      status: affiliateCommissions.status,
      source: affiliateCommissions.source,
      milestone: affiliateCommissions.milestone,
      paymentReference: affiliateCommissions.paymentReference,
      createdAt: affiliateCommissions.createdAt,
      approvedAt: affiliateCommissions.approvedAt,
      reversalReason: affiliateCommissions.reversalReason,
      customerEmail: payments.customerEmail,
      service: payments.service,
    })
    .from(affiliateCommissions)
    .innerJoin(affiliates, eq(affiliates.id, affiliateCommissions.affiliateId))
    .leftJoin(payments, eq(payments.id, affiliateCommissions.paymentId))
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(desc(affiliateCommissions.createdAt))
    .limit(limit)
    .offset(offset);
}

export async function listWithdrawals(options: {
  status?: string;
  limit?: number;
  offset?: number;
}) {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);

  return db
    .select({
      id: affiliateWithdrawals.id,
      affiliateId: affiliateWithdrawals.affiliateId,
      affiliateName: affiliates.name,
      affiliateCode: affiliates.referralCode,
      affiliateEmail: affiliates.email,
      amountSubunit: affiliateWithdrawals.amountSubunit,
      status: affiliateWithdrawals.status,
      bankName: affiliateWithdrawals.bankName,
      bankAccountName: affiliateWithdrawals.bankAccountName,
      bankAccountNumber: affiliateWithdrawals.bankAccountNumber,
      requestedAt: affiliateWithdrawals.requestedAt,
      reviewedAt: affiliateWithdrawals.reviewedAt,
      rejectionReason: affiliateWithdrawals.rejectionReason,
      paidAt: affiliateWithdrawals.paidAt,
      transferReference: affiliateWithdrawals.transferReference,
      adminNote: affiliateWithdrawals.adminNote,
      /**
       * The affiliate's ledger balance right now, shown beside the request.
       *
       * The request already holds this money (it was debited at request time),
       * so this figure is what remains AFTER the hold. An admin seeing a
       * negative number here is looking at an account that has been overpaid,
       * which is exactly when they should not send another transfer.
       */
      balanceSubunit: sql<number>`COALESCE((
        SELECT SUM(l.amount_subunit) FROM affiliate_ledger l
        WHERE l.affiliate_id = ${affiliateWithdrawals.affiliateId}
      ), 0)::int`,
    })
    .from(affiliateWithdrawals)
    .innerJoin(affiliates, eq(affiliates.id, affiliateWithdrawals.affiliateId))
    .where(options.status ? eq(affiliateWithdrawals.status, options.status) : undefined)
    .orderBy(desc(affiliateWithdrawals.requestedAt))
    .limit(limit)
    .offset(offset);
}

/* -------------------------------------------------------------------------- */
/*  Offline payments awaiting verification                                   */
/* -------------------------------------------------------------------------- */

export async function listOfflinePayments(options: {
  status?: string;
  limit?: number;
  offset?: number;
}) {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);

  return db
    .select({
      id: payments.id,
      reference: payments.reference,
      customerName: payments.customerName,
      customerEmail: payments.customerEmail,
      customerPhone: payments.customerPhone,
      service: payments.service,
      milestone: payments.milestone,
      amountSubunit: payments.amountSubunit,
      status: payments.status,
      offlineMethod: payments.offlineMethod,
      evidenceRef: payments.evidenceRef,
      note: payments.note,
      createdAt: payments.createdAt,
      verifiedAt: payments.verifiedAt,
      affiliateId: payments.affiliateId,
      affiliateName: affiliates.name,
      affiliateCode: affiliates.referralCode,
      enquiryRef: referralAttributions.enquiryRef,
      recordedByName: users.name,
    })
    .from(payments)
    .leftJoin(affiliates, eq(affiliates.id, payments.affiliateId))
    .leftJoin(referralAttributions, eq(referralAttributions.id, payments.referralAttributionId))
    .leftJoin(users, eq(users.id, payments.recordedBy))
    .where(
      options.status
        ? and(eq(payments.provider, "offline"), eq(payments.status, options.status))
        : eq(payments.provider, "offline"),
    )
    .orderBy(desc(payments.createdAt))
    .limit(limit)
    .offset(offset);
}

export async function pendingOfflineCount(): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(payments)
    .where(and(eq(payments.provider, "offline"), eq(payments.status, "pending")));

  return row?.n ?? 0;
}

/* -------------------------------------------------------------------------- */
/*  Reporting                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Per-affiliate performance over a window, for the reports screen and the CSV.
 *
 * `days` bounds the window so the query stays index-covered on
 * `referral_clicks(affiliate_id, created_at)` rather than scanning the whole
 * click history, which is the one table here that grows without limit.
 */
export async function affiliatePerformance(days = 30) {
  const since = new Date(Date.now() - days * 864e5);

  return db
    .select({
      id: affiliates.id,
      name: affiliates.name,
      email: affiliates.email,
      referralCode: affiliates.referralCode,
      status: affiliates.status,
      clicks: sql<number>`(
        SELECT COUNT(*) FROM referral_clicks rc
        WHERE rc.affiliate_id = ${affiliates.id} AND rc.created_at >= ${since}
      )::int`,
      leads: sql<number>`(
        SELECT COUNT(*) FROM referral_attributions ra
        WHERE ra.affiliate_id = ${affiliates.id} AND ra.created_at >= ${since}
      )::int`,
      conversions: sql<number>`(
        SELECT COUNT(*) FROM referral_attributions ra
        WHERE ra.affiliate_id = ${affiliates.id} AND ra.converted_at >= ${since}
      )::int`,
      revenueSubunit: sql<number>`COALESCE((
        SELECT SUM(c.eligible_amount_subunit) FROM affiliate_commissions c
        WHERE c.affiliate_id = ${affiliates.id}
          AND c.created_at >= ${since} AND c.status <> 'reversed'
      ), 0)::int`,
      commissionSubunit: sql<number>`COALESCE((
        SELECT SUM(c.amount_subunit) FROM affiliate_commissions c
        WHERE c.affiliate_id = ${affiliates.id}
          AND c.created_at >= ${since} AND c.status <> 'reversed'
      ), 0)::int`,
      paidOutSubunit: sql<number>`COALESCE((
        SELECT SUM(w.amount_subunit) FROM affiliate_withdrawals w
        WHERE w.affiliate_id = ${affiliates.id}
          AND w.status = 'paid' AND w.paid_at >= ${since}
      ), 0)::int`,
    })
    .from(affiliates)
    .orderBy(desc(affiliates.createdAt));
}

/** Daily click and conversion counts, for the trend on the admin overview. */
export async function dailyActivity(days = 14) {
  const since = new Date(Date.now() - days * 864e5);

  const result = await db.execute<{ day: string; clicks: number; conversions: number }>(sql`
    SELECT
      to_char(d.day, 'YYYY-MM-DD') AS day,
      COALESCE(c.n, 0)::int AS clicks,
      COALESCE(v.n, 0)::int AS conversions
    FROM generate_series(${since}::date, CURRENT_DATE, '1 day') AS d(day)
    LEFT JOIN (
      SELECT created_at::date AS day, COUNT(*) AS n
      FROM referral_clicks WHERE created_at >= ${since} GROUP BY 1
    ) c ON c.day = d.day
    LEFT JOIN (
      SELECT converted_at::date AS day, COUNT(*) AS n
      FROM referral_attributions WHERE converted_at >= ${since} GROUP BY 1
    ) v ON v.day = d.day
    ORDER BY d.day
  `);

  return result.rows;
}

/** Click history for one affiliate, for their detail screen. */
export async function recentClicks(affiliateId: string, limit = 20) {
  return db
    .select({
      id: referralClicks.id,
      landingPath: referralClicks.landingPath,
      referrerHost: referralClicks.referrerHost,
      isUnique: referralClicks.isUnique,
      createdAt: referralClicks.createdAt,
    })
    .from(referralClicks)
    .where(eq(referralClicks.affiliateId, affiliateId))
    .orderBy(desc(referralClicks.createdAt))
    .limit(limit);
}

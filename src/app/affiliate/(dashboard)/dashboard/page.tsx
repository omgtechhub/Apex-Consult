import Link from "next/link";
import { sql } from "drizzle-orm";
import {
  ArrowRight,
  Banknote,
  CheckCircle2,
  Clock,
  MousePointerClick,
  Percent,
  Receipt,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";

import { db } from "@/db";
import { requireApprovedAffiliate } from "@/lib/affiliate/auth";
import { affiliateBalance } from "@/lib/affiliate/ledger";
import { commissionPage } from "@/lib/affiliate/commissions";
import { openWithdrawal } from "@/lib/affiliate/withdrawals";
import { getAffiliateSettings } from "@/lib/affiliate/settings";
import {
  COMMISSION_STATUS_META,
  formatBps,
  formatKobo,
  referralLink,
  shortReferralLink,
  type CommissionStatus,
} from "@/lib/affiliate/constants";
import { SITE_URL } from "@/lib/seo";
import { ReferralLink } from "@/components/affiliate/ReferralLink";
import {
  Cell,
  EmptyState,
  Row,
  Section,
  StatTile,
  StatusPill,
  Table,
} from "@/components/affiliate/Primitives";

export const metadata = { title: "Overview" };

/**
 * `force-dynamic`, and that is the correct answer rather than a shortcut.
 *
 * Every figure on this page is per-affiliate and changes the moment a payment
 * settles. A cached render would show one affiliate's balance to another, and
 * `revalidate` on a page whose content is a money balance is a page that is
 * sometimes wrong about money. The queries are indexed and there are four of
 * them; this is not an expensive page to render.
 */
export const dynamic = "force-dynamic";

/**
 * `/affiliate/dashboard` — the overview.
 * ----------------------------------------------------------------------------
 * A SERVER COMPONENT. The only JavaScript this page ships is the referral-link
 * copier and the navigation shell; every figure, pill and table row is rendered
 * on the server. That is what keeps the brief's "do not load affiliate
 * dashboard components for ordinary website visitors" true in the strongest
 * sense — there is almost nothing to load even for the affiliate.
 */
export default async function AffiliateDashboardPage() {
  const affiliate = await requireApprovedAffiliate();

  // The layout has already redirected anyone unauthenticated. This is a type
  // narrowing, not a second gate — but it is also a real backstop if this page
  // is ever reached by a route that skips the layout.
  if (!affiliate) return null;

  const [balance, settings, counts, recentCommissions, pendingWithdrawal] =
    await Promise.all([
      affiliateBalance(affiliate.id),
      getAffiliateSettings(),
      loadCounts(affiliate.id),
      commissionPage(affiliate.id, { limit: 5 }),
      openWithdrawal(affiliate.id),
    ]);

  const rateBps = affiliate.commissionRateBps ?? settings.defaultCommissionBps;

  /**
   * Conversion rate from clicks, shown only once there are enough clicks to
   * mean anything. "100% conversion" off a single click is noise presented as
   * a statistic, and an affiliate reads it as a promise.
   */
  const conversionRate =
    counts.clicks >= 10
      ? `${Math.round((counts.conversions / counts.clicks) * 100)}%`
      : "—";

  return (
    <div>
      <header className="mb-8">
        <h1 className="font-display text-3xl font-black text-ink-950">
          Welcome back, {affiliate.name.split(" ")[0]}
        </h1>
        <p className="mt-1 text-sm text-ink-600">
          You earn{" "}
          <strong className="text-ink-950">{formatBps(rateBps)}</strong> of every
          eligible payment made by a client you refer.
        </p>
      </header>

      {/* The money, first and largest. It is what the page is for. */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          emphasis
          label="Available to withdraw"
          value={formatKobo(balance.availableSubunit)}
          hint={
            balance.availableSubunit >= settings.minWithdrawalSubunit
              ? "Ready to request."
              : `Minimum withdrawal is ${formatKobo(settings.minWithdrawalSubunit)}.`
          }
          icon={Wallet}
          href="/affiliate/withdrawals"
        />
        <StatTile
          label="Pending commission"
          value={formatKobo(balance.pendingSubunit)}
          hint="Earned, awaiting approval by our team."
          icon={Clock}
          href="/affiliate/commissions?status=pending"
        />
        <StatTile
          label="Total earned"
          value={formatKobo(balance.lifetimeEarnedSubunit)}
          hint="All approved commission, lifetime."
          icon={TrendingUp}
          href="/affiliate/commissions"
        />
        <StatTile
          label="Paid out"
          value={formatKobo(balance.withdrawnSubunit)}
          hint="Transferred to your bank account."
          icon={Banknote}
          href="/affiliate/withdrawals"
        />
      </div>

      {pendingWithdrawal ? (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4">
          <p className="text-sm leading-relaxed text-amber-900">
            <strong className="tabular-nums">
              {formatKobo(pendingWithdrawal.amountSubunit)}
            </strong>{" "}
            withdrawal{" "}
            {pendingWithdrawal.status === "approved"
              ? "approved — your transfer is being sent."
              : "awaiting approval."}
          </p>
          <Link
            href="/affiliate/withdrawals"
            className="text-sm font-semibold text-amber-900 underline underline-offset-4"
          >
            View
          </Link>
        </div>
      ) : null}

      {/* Traffic */}
      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Referral clicks"
          value={counts.clicks}
          hint="People who opened your link."
          icon={MousePointerClick}
        />
        <StatTile
          label="Referred people"
          value={counts.leads}
          hint={`${counts.liveLeads} still inside the ${settings.attributionDays}-day window.`}
          icon={Users}
          href="/affiliate/referrals"
        />
        <StatTile
          label="Conversions"
          value={counts.conversions}
          hint="Referrals who became paying clients."
          icon={CheckCircle2}
          href="/affiliate/referrals?filter=converted"
        />
        <StatTile
          label="Conversion rate"
          value={conversionRate}
          hint={
            counts.clicks >= 10
              ? "Clicks that became paying clients."
              : "Shown once you have 10 clicks."
          }
          icon={Percent}
        />
      </div>

      <div className="mb-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
        <ReferralLink
          code={affiliate.referralCode}
          longLink={referralLink(SITE_URL, affiliate.referralCode)}
          shortLink={shortReferralLink(SITE_URL, affiliate.referralCode)}
        />

        {/* What to actually say. The commonest reason an affiliate never
            converts anyone is not knowing how to describe the service. */}
        <div className="rounded-2xl border border-ink-200/60 bg-surface p-5">
          <h2 className="mb-3 font-display text-base font-bold text-ink-950">
            What you can promote
          </h2>
          <ul className="space-y-2 text-sm text-ink-700">
            {[
              "Research guidance and methodology consultation",
              "One-to-one tutoring and academic coaching",
              "Proofreading, editing and formatting",
              "Statistical and data analysis support (SPSS, R)",
              "Study abroad, admission and scholarship guidance",
              "CVs, statements of purpose and business proposals",
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                  aria-hidden
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3.5">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-red-800">
              Never promote
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-red-800">
              Results, prices or turnaround times we have not published. Bots,
              click farms or incentivised clicks. Unsolicited bulk messages,
              brand-name search ads or coupon-site listings. Posing as
              Altivance, or referring yourself. Each of these breaches the
              programme terms and forfeits unpaid commission.
            </p>
            <Link
              href="/affiliate-program/terms"
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-red-800 underline underline-offset-2"
            >
              Read the full terms <ArrowRight className="h-3 w-3" aria-hidden />
            </Link>
          </div>
        </div>
      </div>

      <Section
        title="Recent commissions"
        description="Your five most recent. Each one comes from a single verified payment, so an instalment plan produces one row per instalment."
        action={
          <Link
            href="/affiliate/commissions"
            className="flex items-center gap-1 text-sm font-medium text-brand-500 hover:underline"
          >
            All commissions <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        }
      >
        {recentCommissions.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="No commissions yet"
            body="Share your referral link. When someone who used it pays for a service, your commission appears here automatically."
          />
        ) : (
          <Table
            caption="Your most recent commissions"
            head={["Reference", "Payment", "Rate", "Commission", "Status", "Date"]}
          >
            {recentCommissions.map((c) => {
              const meta =
                COMMISSION_STATUS_META[c.status as CommissionStatus] ??
                COMMISSION_STATUS_META.pending;

              return (
                <Row key={c.id}>
                  <Cell label="Reference">
                    <span className="font-mono text-xs text-ink-600">
                      {c.enquiryRef ?? "—"}
                    </span>
                  </Cell>
                  <Cell label="Payment" numeric>
                    {formatKobo(c.eligibleAmountSubunit)}
                  </Cell>
                  <Cell label="Rate" numeric>
                    {formatBps(c.rateBps)}
                  </Cell>
                  <Cell label="Commission" numeric>
                    <strong className="text-ink-950">{formatKobo(c.amountSubunit)}</strong>
                  </Cell>
                  <Cell label="Status">
                    <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                  </Cell>
                  <Cell label="Date">
                    <time
                      dateTime={c.createdAt?.toISOString()}
                      className="text-xs text-ink-500"
                    >
                      {c.createdAt?.toLocaleDateString("en-NG", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      }) ?? "—"}
                    </time>
                  </Cell>
                </Row>
              );
            })}
          </Table>
        )}
      </Section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

/**
 * The four traffic counts, in ONE query.
 *
 * Four separate `count()` calls would be four round trips to Neon, which on a
 * cold serverless connection is the difference between a fast dashboard and a
 * sluggish one. Each count is an independent scalar subquery, so none of them
 * can multiply another's rows the way a join across clicks and attributions
 * would.
 *
 * Issued through `db.execute` rather than the query builder because this
 * statement has no driving table — it is four scalars and nothing else. The
 * builder form would need a `FROM`, and the obvious candidate
 * (`referral_attributions`) returns NO ROWS for an affiliate who has never
 * been clicked, which is every affiliate on their first day: the dashboard
 * would render zeros by accident rather than by calculation, and would keep
 * doing so if a click ever existed without an attribution.
 *
 * `affiliateId` is a bound parameter — the `sql` tag emits `$1` — so this is
 * not a SQL-injection surface despite reading like interpolation.
 */
async function loadCounts(affiliateId: string) {
  const result = await db.execute<{
    clicks: number;
    leads: number;
    conversions: number;
    live_leads: number;
  }>(sql`
    SELECT
      (SELECT COUNT(*) FROM referral_clicks
       WHERE affiliate_id = ${affiliateId})::int AS clicks,
      (SELECT COUNT(*) FROM referral_attributions
       WHERE affiliate_id = ${affiliateId})::int AS leads,
      (SELECT COUNT(*) FROM referral_attributions
       WHERE affiliate_id = ${affiliateId} AND converted_at IS NOT NULL)::int AS conversions,
      (SELECT COUNT(*) FROM referral_attributions
       WHERE affiliate_id = ${affiliateId}
         AND expires_at > now() AND converted_at IS NULL)::int AS live_leads
  `);

  const row = result.rows[0];

  return {
    clicks: row?.clicks ?? 0,
    leads: row?.leads ?? 0,
    conversions: row?.conversions ?? 0,
    liveLeads: row?.live_leads ?? 0,
  };
}

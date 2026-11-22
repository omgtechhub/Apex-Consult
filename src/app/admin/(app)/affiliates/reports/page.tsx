import Link from "next/link";
import { ArrowLeft, Download, TrendingUp } from "lucide-react";

import { getStaffUser, can } from "@/lib/auth";
import { affiliatePerformance, dailyActivity } from "@/lib/affiliate/admin";
import { programmeTotals } from "@/lib/affiliate/ledger";
import { formatKobo } from "@/lib/affiliate/constants";
import {
  Cell,
  EmptyState,
  NotPermitted,
  Row,
  Section,
  StatTile,
  Table,
} from "@/components/affiliate/Primitives";
import { cn } from "@/lib/utils";

export const metadata = { title: "Affiliate reports" };
export const dynamic = "force-dynamic";

/** The windows the report offers. Validated against this list, not free-form. */
const WINDOWS = [7, 30, 90, 365] as const;

/**
 * `/admin/affiliates/reports` — performance per affiliate, and the CSV export.
 * ----------------------------------------------------------------------------
 * The chart is inline SVG with no charting library.
 *
 * That is a deliberate reading of the brief's "avoid unnecessary
 * dependencies": a 14-bar activity sparkline does not justify adding Recharts
 * or Chart.js to a site whose whole JavaScript budget is being guarded. Two
 * `<rect>` series inside one viewBox render identically, cost nothing, and
 * work before hydration because they are server-rendered markup.
 */
export default async function AdminAffiliateReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  const user = await getStaffUser();
  if (!can(user, "manage-affiliates")) return <NotPermitted what="Affiliate reporting" />;

  const params = await searchParams;
  const requested = Number(params.days);
  const days = (WINDOWS as readonly number[]).includes(requested) ? requested : 30;

  const [performance, totals, activity] = await Promise.all([
    affiliatePerformance(days),
    programmeTotals(),
    dailyActivity(14),
  ]);

  // Only affiliates who did something in the window. A report listing fifty
  // rows of zeroes is a report nobody reads.
  const active = performance.filter(
    (p) => p.clicks > 0 || p.leads > 0 || p.commissionSubunit > 0,
  );

  const windowTotals = active.reduce(
    (acc, p) => ({
      clicks: acc.clicks + p.clicks,
      leads: acc.leads + p.leads,
      conversions: acc.conversions + p.conversions,
      revenue: acc.revenue + p.revenueSubunit,
      commission: acc.commission + p.commissionSubunit,
    }),
    { clicks: 0, leads: 0, conversions: 0, revenue: 0, commission: 0 },
  );

  const peak = Math.max(1, ...activity.map((d) => Math.max(d.clicks, d.conversions)));

  return (
    <div>
      <Link
        href="/admin/affiliates"
        className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-600 transition-colors hover:text-brand-500"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Affiliates
      </Link>

      <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-black text-ink-950">
            Affiliate reports
          </h1>
          <p className="mt-1 text-sm text-ink-600">
            Performance over the last {days} days.
          </p>
        </div>

        {/*
          A plain link to a route handler, not a fetch-and-blob download. The
          browser handles `Content-Disposition: attachment` natively, which
          means no client JavaScript, correct behaviour on mobile Safari, and a
          URL that can be bookmarked or opened by a script.
        */}
        <a
          href={`/api/admin/affiliates/export?days=${days}`}
          className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-4 py-2.5 text-sm font-semibold text-on-brand shadow-layered-brand"
        >
          <Download className="h-4 w-4" aria-hidden /> Export CSV
        </a>
      </header>

      <div className="mb-8 flex flex-wrap gap-2">
        {WINDOWS.map((w) => (
          <Link
            key={w}
            href={`/admin/affiliates/reports?days=${w}`}
            aria-current={days === w ? "page" : undefined}
            className={cn(
              "rounded-full border px-3.5 py-2 text-xs font-medium transition-colors",
              days === w
                ? "border-brand-500/40 bg-brand-50 text-brand-500"
                : "border-ink-200 bg-surface text-ink-600 hover:border-brand-500/30",
            )}
          >
            {w === 365 ? "12 months" : `${w} days`}
          </Link>
        ))}
      </div>

      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatTile label={`Clicks (${days}d)`} value={windowTotals.clicks} />
        <StatTile label={`New leads (${days}d)`} value={windowTotals.leads} />
        <StatTile label={`Conversions (${days}d)`} value={windowTotals.conversions} />
        <StatTile
          label={`Referred revenue (${days}d)`}
          value={formatKobo(windowTotals.revenue)}
        />
        <StatTile
          label={`Commission (${days}d)`}
          value={formatKobo(windowTotals.commission)}
          hint={
            windowTotals.revenue > 0
              ? `${Math.round((windowTotals.commission / windowTotals.revenue) * 100)}% of referred revenue`
              : undefined
          }
        />
      </div>

      {/* ---- 14-day activity, hand-rolled SVG ----------------------------- */}
      <Section
        title="Last 14 days"
        description="Clicks and conversions per day across the whole programme."
      >
        <div className="rounded-2xl border border-ink-200/60 bg-surface p-5">
          <div className="mb-4 flex flex-wrap gap-4 text-xs">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-brand-300" aria-hidden />
              <span className="text-ink-600">Clicks</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-brand-500" aria-hidden />
              <span className="text-ink-600">Conversions</span>
            </span>
          </div>

          {/*
            `role="img"` with an `aria-label` summarising the data, because a
            bar chart conveys nothing to a screen reader. The table below
            carries the per-affiliate figures, so the chart is genuinely
            decorative detail rather than the only source of this information.
          */}
          <svg
            viewBox="0 0 560 140"
            className="h-36 w-full"
            role="img"
            aria-label={`Daily activity over 14 days. ${activity.reduce((s, d) => s + d.clicks, 0)} clicks and ${activity.reduce((s, d) => s + d.conversions, 0)} conversions in total. Peak ${peak} in a day.`}
            preserveAspectRatio="none"
          >
            {activity.map((d, i) => {
              const slot = 560 / Math.max(activity.length, 1);
              const x = i * slot;
              const barWidth = Math.max(2, slot * 0.33);
              const clickHeight = (d.clicks / peak) * 112;
              const convHeight = (d.conversions / peak) * 112;

              return (
                <g key={d.day}>
                  <rect
                    x={x + slot * 0.1}
                    y={124 - clickHeight}
                    width={barWidth}
                    height={Math.max(d.clicks > 0 ? 2 : 0, clickHeight)}
                    rx={1.5}
                    className="fill-brand-300"
                  />
                  <rect
                    x={x + slot * 0.1 + barWidth + 2}
                    y={124 - convHeight}
                    width={barWidth}
                    height={Math.max(d.conversions > 0 ? 2 : 0, convHeight)}
                    rx={1.5}
                    className="fill-brand-500"
                  />
                </g>
              );
            })}
            <line x1="0" y1="124" x2="560" y2="124" className="stroke-ink-200" strokeWidth="1" />
          </svg>

          <div className="mt-2 flex justify-between text-xs text-ink-500">
            <span>{activity[0]?.day ?? ""}</span>
            <span>{activity[activity.length - 1]?.day ?? ""}</span>
          </div>
        </div>
      </Section>

      {/* ---- Per-affiliate ------------------------------------------------ */}
      <Section
        title="Per affiliate"
        description={`Only affiliates with activity in the last ${days} days. Conversion rate is shown once an affiliate has 10 clicks in the window.`}
      >
        {active.length === 0 ? (
          <EmptyState
            icon={TrendingUp}
            title="No activity in this window"
            body="Try a longer window, or check that affiliates have been approved and are sharing their links."
          />
        ) : (
          <Table
            caption={`Affiliate performance over the last ${days} days`}
            head={[
              "Affiliate",
              "Code",
              "Clicks",
              "Leads",
              "Conv.",
              "Rate",
              "Referred revenue",
              "Commission",
              "Paid out",
            ]}
          >
            {active.map((p) => (
              <Row key={p.id}>
                <Cell label="Affiliate">
                  <Link
                    href={`/admin/affiliates/${p.id}`}
                    className="font-medium text-ink-950 hover:text-brand-500"
                  >
                    {p.name}
                  </Link>
                  <span className="block truncate text-xs text-ink-500">{p.email}</span>
                </Cell>
                <Cell label="Code">
                  <span className="font-mono text-xs text-ink-600">{p.referralCode}</span>
                </Cell>
                <Cell label="Clicks" numeric>
                  {p.clicks}
                </Cell>
                <Cell label="Leads" numeric>
                  {p.leads}
                </Cell>
                <Cell label="Conversions" numeric>
                  {p.conversions}
                </Cell>
                <Cell label="Conversion rate" numeric>
                  {p.clicks >= 10 ? (
                    `${Math.round((p.conversions / p.clicks) * 100)}%`
                  ) : (
                    <span className="text-ink-500">—</span>
                  )}
                </Cell>
                <Cell label="Referred revenue" numeric>
                  {formatKobo(p.revenueSubunit)}
                </Cell>
                <Cell label="Commission" numeric>
                  <strong className="text-ink-950">{formatKobo(p.commissionSubunit)}</strong>
                </Cell>
                <Cell label="Paid out" numeric>
                  {formatKobo(p.paidOutSubunit)}
                </Cell>
              </Row>
            ))}
          </Table>
        )}
      </Section>

      <div className="rounded-2xl border border-ink-200/60 bg-surface p-5">
        <h2 className="mb-2 font-display text-base font-bold text-ink-950">
          Programme to date
        </h2>
        <dl className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["Commissions recorded", String(totals.commissionCount)],
            ["Referred revenue", formatKobo(totals.eligibleRevenue)],
            ["Commission pending", formatKobo(totals.pendingCommission)],
            ["Commission available", formatKobo(totals.approvedCommission)],
            ["Commission paid", formatKobo(totals.paidCommission)],
            ["Commission reversed", formatKobo(totals.reversedCommission)],
          ].map(([term, value]) => (
            <div key={term} className="flex justify-between gap-4 border-b border-ink-200/60 pb-2">
              <dt className="text-ink-500">{term}</dt>
              <dd className="font-medium tabular-nums text-ink-950">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

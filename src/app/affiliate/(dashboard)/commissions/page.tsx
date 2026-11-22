import Link from "next/link";
import { Receipt } from "lucide-react";

import { requireApprovedAffiliate } from "@/lib/affiliate/auth";
import { commissionCount, commissionPage } from "@/lib/affiliate/commissions";
import { affiliateBalance } from "@/lib/affiliate/ledger";
import { getAffiliateSettings } from "@/lib/affiliate/settings";
import {
  COMMISSION_STATUSES,
  COMMISSION_STATUS_META,
  formatBps,
  formatKobo,
  milestoneLabelSafe,
  type CommissionStatus,
} from "@/lib/affiliate/constants";
import {
  Cell,
  EmptyState,
  Pagination,
  Row,
  Section,
  StatTile,
  StatusPill,
  Table,
} from "@/components/affiliate/Primitives";
import { cn } from "@/lib/utils";

export const metadata = { title: "Commissions" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

/**
 * `/affiliate/commissions` — the full commission history.
 *
 * One row per verified payment, which is what makes instalments legible: a
 * client on the published 50/30/20 terms produces three rows against the same
 * enquiry reference, each with its own date and its own status. An affiliate
 * can add them up and check the total against their balance, which is the
 * whole point of showing the eligible payment amount alongside the rate.
 */
export default async function AffiliateCommissionsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; status?: string }>;
}) {
  const affiliate = await requireApprovedAffiliate();
  if (!affiliate) return null;

  const params = await searchParams;
  const page = Math.max(1, Number(params.page) || 1);

  // Validated against the known vocabulary rather than passed through. An
  // arbitrary `?status=` would otherwise reach the query as a filter value.
  const status = COMMISSION_STATUSES.includes(params.status as CommissionStatus)
    ? (params.status as CommissionStatus)
    : undefined;

  const [rows, total, balance, settings] = await Promise.all([
    commissionPage(affiliate.id, {
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      status,
    }),
    commissionCount(affiliate.id, status),
    affiliateBalance(affiliate.id),
    getAffiliateSettings(),
  ]);

  const rateBps = affiliate.commissionRateBps ?? settings.defaultCommissionBps;

  return (
    <div>
      <header className="mb-6">
        <h1 className="font-display text-3xl font-black text-ink-950">Commissions</h1>
        <p className="mt-1 text-sm text-ink-600">
          One entry per verified payment, at {formatBps(rateBps)}. Instalments
          each earn separately.
        </p>
      </header>

      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Available" value={formatKobo(balance.availableSubunit)} />
        <StatTile label="Pending approval" value={formatKobo(balance.pendingSubunit)} />
        <StatTile label="Lifetime earned" value={formatKobo(balance.lifetimeEarnedSubunit)} />
        <StatTile
          label="Reversed"
          value={formatKobo(balance.reversedSubunit)}
          hint={
            balance.reversedSubunit > 0
              ? "From refunded or cancelled payments."
              : "Nothing reversed."
          }
        />
      </div>

      <div className="mb-6 flex flex-wrap gap-2">
        <FilterTab href="/affiliate/commissions" active={!status}>
          All
        </FilterTab>
        {COMMISSION_STATUSES.map((s) => (
          <FilterTab
            key={s}
            href={`/affiliate/commissions?status=${s}`}
            active={status === s}
          >
            {COMMISSION_STATUS_META[s].label}
          </FilterTab>
        ))}
      </div>

      <Section title={status ? COMMISSION_STATUS_META[status].label : "All commissions"}>
        {rows.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="Nothing here yet"
            body={
              status
                ? "No commissions currently have this status."
                : "When a client you referred makes a verified payment, your commission appears here within moments."
            }
            action={
              <Link
                href="/affiliate/dashboard"
                className="inline-flex rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-4 py-2.5 text-sm font-semibold text-on-brand shadow-layered-brand"
              >
                Back to overview
              </Link>
            }
          />
        ) : (
          <>
            <Table
              caption="Your commission history, newest first"
              head={[
                "Reference",
                "Payment",
                "Stage",
                "Rate",
                "Commission",
                "Status",
                "Date",
              ]}
            >
              {rows.map((c) => {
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
                    <Cell label="Stage">
                      <span className="text-xs text-ink-600">
                        {milestoneLabelSafe(c.milestone)}
                      </span>
                    </Cell>
                    <Cell label="Rate" numeric>
                      {formatBps(c.rateBps)}
                    </Cell>
                    <Cell label="Commission" numeric>
                      <strong
                        className={cn(
                          c.status === "reversed" ? "text-ink-500 line-through" : "text-ink-950",
                        )}
                      >
                        {formatKobo(c.amountSubunit)}
                      </strong>
                    </Cell>
                    <Cell label="Status">
                      <span className="inline-flex flex-col items-end gap-1 sm:items-start">
                        <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                        {c.reversalReason ? (
                          <span className="max-w-[16rem] text-right text-xs text-ink-500 sm:text-left">
                            {c.reversalReason}
                          </span>
                        ) : null}
                      </span>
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

            <Pagination
              basePath="/affiliate/commissions"
              page={page}
              pageSize={PAGE_SIZE}
              total={total}
              params={{ status }}
            />
          </>
        )}
      </Section>

      <div className="rounded-2xl border border-ink-200/60 bg-surface p-5">
        <h2 className="mb-2 font-display text-base font-bold text-ink-950">
          What the statuses mean
        </h2>
        <dl className="space-y-2.5 text-sm leading-relaxed text-ink-700">
          <div>
            <dt className="inline font-semibold text-ink-950">Pending review — </dt>
            <dd className="inline">
              the payment is verified and your commission is calculated. Our team
              checks it before it becomes withdrawable.
            </dd>
          </div>
          <div>
            <dt className="inline font-semibold text-ink-950">Available — </dt>
            <dd className="inline">approved and included in your withdrawable balance.</dd>
          </div>
          <div>
            <dt className="inline font-semibold text-ink-950">Paid out — </dt>
            <dd className="inline">settled by a bank transfer to your account.</dd>
          </div>
          <div>
            <dt className="inline font-semibold text-ink-950">Reversed — </dt>
            <dd className="inline">
              the underlying payment was refunded or cancelled, so the commission
              was removed. The reason is shown against the entry.
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

function FilterTab({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-full border px-3.5 py-2 text-xs font-medium transition-colors",
        active
          ? "border-brand-500/40 bg-brand-50 text-brand-500"
          : "border-ink-200 bg-surface text-ink-600 hover:border-brand-500/30",
      )}
    >
      {children}
    </Link>
  );
}

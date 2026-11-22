import Link from "next/link";
import { revalidatePath } from "next/cache";
import { ArrowRight, Download, Search, Users } from "lucide-react";

import { getStaffUser, can } from "@/lib/auth";
import {
  affiliateStatusCounts,
  listAffiliates,
  setAffiliateStatus,
} from "@/lib/affiliate/admin";
import { programmeTotals } from "@/lib/affiliate/ledger";
import { pendingOfflineCount } from "@/lib/affiliate/admin";
import { getAffiliateSettings } from "@/lib/affiliate/settings";
import {
  AFFILIATE_STATUSES,
  AFFILIATE_STATUS_META,
  formatBps,
  formatKobo,
  type AffiliateStatus,
} from "@/lib/affiliate/constants";
import {
  Cell,
  EmptyState,
  NotPermitted,
  Pagination,
  Row,
  Section,
  StatTile,
  StatusPill,
  Table,
} from "@/components/affiliate/Primitives";
import { cn } from "@/lib/utils";

export const metadata = { title: "Affiliates" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

/**
 * `/admin/affiliates` — the programme overview and the review queue.
 * ----------------------------------------------------------------------------
 * ADMIN ONLY. The guard is at the top of the component and returns a refusal
 * rather than redirecting, so a consultant who follows a link gets an
 * explanation instead of a bounce to a dashboard that does not say why.
 *
 * Mutations are inline Server Actions, matching the convention the existing
 * admin area already uses (see `src/app/admin/(app)/posts/new/page.tsx`). Each
 * one re-reads the acting user inside the action and re-checks the capability:
 * the page-level guard controls what is RENDERED, and the action-level guard
 * controls what can be DONE. A hidden button is not a permission, and a Server
 * Action is a POST endpoint that anyone who has seen the page can call.
 */
export default async function AdminAffiliatesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  const user = await getStaffUser();

  if (!can(user, "manage-affiliates")) {
    return <NotPermitted />;
  }

  const params = await searchParams;
  const page = Math.max(1, Number(params.page) || 1);
  const search = params.q?.trim() || undefined;

  const status = AFFILIATE_STATUSES.includes(params.status as AffiliateStatus)
    ? (params.status as AffiliateStatus)
    : params.status === "all" || !params.status
      ? undefined
      : undefined;

  const [rows, counts, totals, settings, pendingOffline] = await Promise.all([
    listAffiliates({ status, search, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    affiliateStatusCounts(),
    programmeTotals(),
    getAffiliateSettings(),
    pendingOfflineCount(),
  ]);

  /**
   * Review an application.
   *
   * The status arrives from the form, so it is validated against the known
   * vocabulary before it reaches the database — otherwise a crafted POST could
   * set an affiliate's status to any string at all, and every `=== "approved"`
   * check in the codebase would then be comparing against something nobody
   * anticipated.
   */
  async function review(formData: FormData) {
    "use server";

    const actor = await getStaffUser();
    if (!can(actor, "manage-affiliates")) throw new Error("Not permitted");

    const id = String(formData.get("id") || "");
    const next = String(formData.get("status") || "");
    const reason = String(formData.get("reason") || "").trim();

    if (!id) throw new Error("Which affiliate?");
    if (!AFFILIATE_STATUSES.includes(next as AffiliateStatus)) {
      throw new Error(`Unknown status: ${next}`);
    }

    await setAffiliateStatus(id, next as AffiliateStatus, actor!.id, reason || null);

    revalidatePath("/admin/affiliates");
    revalidatePath(`/admin/affiliates/${id}`);
  }

  return (
    <div>
      <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-black text-ink-950">Affiliates</h1>
          <p className="mt-1 text-sm text-ink-600">
            {counts.all ?? 0} total ·{" "}
            <strong className="text-ink-950">{counts.pending ?? 0}</strong> awaiting
            review · default rate {formatBps(settings.defaultCommissionBps)}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/affiliates/reports"
            className="flex items-center gap-2 rounded-xl border border-ink-200 bg-surface px-4 py-2.5 text-sm font-medium text-ink-700 transition-colors hover:border-brand-500/40"
          >
            <Download className="h-4 w-4" aria-hidden /> Reports
          </Link>
          <Link
            href="/admin/affiliates/settings"
            className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-4 py-2.5 text-sm font-semibold text-on-brand shadow-layered-brand"
          >
            Programme settings
          </Link>
        </div>
      </header>

      {/* Attention queues, first. These are the things needing a human. */}
      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Awaiting review"
          value={counts.pending ?? 0}
          hint="Applications to approve or reject."
          href="/admin/affiliates?status=pending"
          icon={Users}
          emphasis={(counts.pending ?? 0) > 0}
        />
        <StatTile
          label="Pending commission"
          value={formatKobo(totals.pendingCommission)}
          hint="Calculated, awaiting your approval."
          href="/admin/affiliates/commissions?status=pending"
        />
        <StatTile
          label="Withdrawals to review"
          value={totals.withdrawalsRequestedCount}
          hint={formatKobo(totals.withdrawalsRequested)}
          href="/admin/affiliates/withdrawals?status=requested"
        />
        <StatTile
          label="Offline payments to verify"
          value={pendingOffline}
          hint="Bank transfers awaiting confirmation."
          href="/admin/affiliates/payments?status=pending"
        />
      </div>

      {/* Programme totals. Reference, not action. */}
      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Referred revenue"
          value={formatKobo(totals.eligibleRevenue)}
          hint="Verified payments that earned commission."
        />
        <StatTile label="Commission available" value={formatKobo(totals.approvedCommission)} />
        <StatTile label="Commission paid out" value={formatKobo(totals.withdrawalsPaid)} />
        <StatTile
          label="Reversed"
          value={formatKobo(totals.reversedCommission)}
          hint="From refunds and cancellations."
        />
      </div>

      {/* Filters + search. A GET form, so the result is a shareable URL. */}
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <FilterTab href="/admin/affiliates" active={!status}>
          All ({counts.all ?? 0})
        </FilterTab>
        {AFFILIATE_STATUSES.map((s) => (
          <FilterTab
            key={s}
            href={`/admin/affiliates?status=${s}`}
            active={status === s}
          >
            {AFFILIATE_STATUS_META[s].label} ({counts[s] ?? 0})
          </FilterTab>
        ))}

        <form action="/admin/affiliates" method="GET" className="ml-auto flex gap-2">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400"
              aria-hidden
            />
            <input
              name="q"
              defaultValue={search ?? ""}
              placeholder="Name, email or code"
              aria-label="Search affiliates"
              className="w-56 rounded-xl border border-ink-200 bg-canvas py-2 pl-9 pr-3 text-sm text-ink-950 placeholder-ink-400 focus:border-brand-500/50 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl border border-ink-200 bg-surface px-3 py-2 text-sm font-medium text-ink-700 transition-colors hover:border-brand-500/40"
          >
            Search
          </button>
        </form>
      </div>

      <Section title={status ? AFFILIATE_STATUS_META[status].label : "All affiliates"}>
        {rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title={search ? "No matches" : "No affiliates yet"}
            body={
              search
                ? `Nothing matched “${search}”.`
                : "Applications from /affiliate-program will appear here for review."
            }
          />
        ) : (
          <>
            <Table
              caption="Affiliates with their performance figures"
              head={[
                "Affiliate",
                "Code",
                "Rate",
                "Clicks",
                "Leads",
                "Conv.",
                "Earned",
                "Pending",
                "Balance",
                "Status",
                "",
              ]}
            >
              {rows.map((a) => {
                const meta =
                  AFFILIATE_STATUS_META[a.status as AffiliateStatus] ??
                  AFFILIATE_STATUS_META.pending;

                return (
                  <Row key={a.id}>
                    <Cell label="Affiliate">
                      <Link
                        href={`/admin/affiliates/${a.id}`}
                        className="font-medium text-ink-950 hover:text-brand-500"
                      >
                        {a.name}
                      </Link>
                      <span className="block truncate text-xs text-ink-500">{a.email}</span>
                    </Cell>

                    <Cell label="Code">
                      <span className="font-mono text-xs text-ink-600">{a.referralCode}</span>
                    </Cell>

                    <Cell label="Rate" numeric>
                      {a.commissionRateBps === null ? (
                        <span className="text-ink-500">
                          {formatBps(settings.defaultCommissionBps)}
                        </span>
                      ) : (
                        <strong className="text-ink-950">{formatBps(a.commissionRateBps)}</strong>
                      )}
                    </Cell>

                    <Cell label="Clicks" numeric>
                      {a.clicks}
                    </Cell>
                    <Cell label="Leads" numeric>
                      {a.leads}
                    </Cell>
                    <Cell label="Conversions" numeric>
                      {a.conversions}
                    </Cell>
                    <Cell label="Earned" numeric>
                      {formatKobo(a.earnedSubunit)}
                    </Cell>
                    <Cell label="Pending" numeric>
                      {formatKobo(a.pendingSubunit)}
                    </Cell>
                    <Cell label="Balance" numeric>
                      <span
                        className={
                          a.availableSubunit < 0 ? "font-medium text-red-700" : "text-ink-700"
                        }
                      >
                        {formatKobo(a.availableSubunit)}
                      </span>
                    </Cell>

                    <Cell label="Status">
                      <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                    </Cell>

                    <Cell label="">
                      <div className="flex flex-wrap justify-end gap-1.5 sm:justify-start">
                        {a.status === "pending" ? (
                          <>
                            <ActionButton
                              action={review}
                              id={a.id}
                              status="approved"
                              label="Approve"
                              tone="positive"
                            />
                            <ActionButton
                              action={review}
                              id={a.id}
                              status="rejected"
                              label="Reject"
                              tone="critical"
                            />
                          </>
                        ) : a.status === "approved" ? (
                          <ActionButton
                            action={review}
                            id={a.id}
                            status="suspended"
                            label="Suspend"
                            tone="critical"
                          />
                        ) : (
                          <ActionButton
                            action={review}
                            id={a.id}
                            status="approved"
                            label="Reinstate"
                            tone="positive"
                          />
                        )}
                        <Link
                          href={`/admin/affiliates/${a.id}`}
                          className="flex items-center gap-1 rounded-lg border border-ink-200 px-2.5 py-1 text-xs font-medium text-ink-600 transition-colors hover:border-brand-500/40 hover:text-brand-500"
                        >
                          Open <ArrowRight className="h-3 w-3" aria-hidden />
                        </Link>
                      </div>
                    </Cell>
                  </Row>
                );
              })}
            </Table>

            <Pagination
              basePath="/admin/affiliates"
              page={page}
              pageSize={PAGE_SIZE}
              total={status ? (counts[status] ?? 0) : (counts.all ?? 0)}
              params={{ status, q: search }}
            />
          </>
        )}
      </Section>

      <p className="text-xs leading-relaxed text-ink-500">
        Approving an affiliate activates their referral link immediately.
        Rejecting or suspending one revokes their sessions and stops new
        attribution at once; commission already earned is unaffected. Open an
        affiliate to add a reason, change their rate, or review their referrals.
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

/**
 * One review action as its own tiny form.
 *
 * A form per button rather than one form with several submit buttons, because
 * each needs a different `status` value and `formAction` on a button is not
 * supported consistently enough to rely on for something that changes who gets
 * paid. A hidden input is unambiguous — and the server validates the value
 * regardless of what the form sent.
 */
function ActionButton({
  action,
  id,
  status,
  label,
  tone,
}: {
  action: (formData: FormData) => Promise<void>;
  id: string;
  status: string;
  label: string;
  tone: "positive" | "critical";
}) {
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <button
        type="submit"
        className={cn(
          "rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
          tone === "positive"
            ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
            : "border-red-200 bg-red-50 text-red-700 hover:bg-red-100",
        )}
      >
        {label}
      </button>
    </form>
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

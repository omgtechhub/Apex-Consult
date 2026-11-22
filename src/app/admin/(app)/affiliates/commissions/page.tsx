import Link from "next/link";
import { revalidatePath } from "next/cache";
import { ArrowLeft, Receipt } from "lucide-react";

import { getStaffUser, can } from "@/lib/auth";
import { listCommissions } from "@/lib/affiliate/admin";
import { programmeTotals } from "@/lib/affiliate/ledger";
import { approveCommission, reverseCommission } from "@/lib/affiliate/commissions";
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
  NotPermitted,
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

const PAGE_SIZE = 25;

/**
 * `/admin/affiliates/commissions` — the approval queue.
 * ----------------------------------------------------------------------------
 * This is the control point the whole commission design rests on. A commission
 * is created automatically from a verified payment, but it is NOT money owed
 * until a human agrees it is: self-referral through a second email address,
 * a referral that was really the business's own lead, a payment that is about
 * to be refunded. None of those can be detected automatically, and all of them
 * are caught here.
 *
 * Which is why `auto_approve_commissions` defaults to off, and why this screen
 * shows the client's email and the payment reference — the two fields an admin
 * actually needs to judge whether a referral was genuine.
 */
export default async function AdminCommissionsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const user = await getStaffUser();
  if (!can(user, "manage-payouts")) return <NotPermitted what="Commission approval" />;

  const params = await searchParams;
  const page = Math.max(1, Number(params.page) || 1);

  const status = COMMISSION_STATUSES.includes(params.status as CommissionStatus)
    ? (params.status as CommissionStatus)
    : undefined;

  const [rows, totals] = await Promise.all([
    listCommissions({ status, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    programmeTotals(),
  ]);

  async function approve(formData: FormData) {
    "use server";
    const actor = await getStaffUser();
    if (!can(actor, "manage-payouts")) throw new Error("Not permitted");

    const result = await approveCommission(String(formData.get("commissionId") || ""), actor!.id);
    if (!result.ok) throw new Error(result.message ?? "Could not approve that commission");

    revalidatePath("/admin/affiliates/commissions");
    revalidatePath("/admin/affiliates");
  }

  async function reverse(formData: FormData) {
    "use server";
    const actor = await getStaffUser();
    if (!can(actor, "manage-payouts")) throw new Error("Not permitted");

    // A reason is mandatory because the affiliate is shown it. A reversal with
    // no explanation is the single most reliable way to generate a dispute.
    const reason = String(formData.get("reason") || "").trim();
    if (!reason) throw new Error("A reversal needs a reason — the affiliate is shown it");

    const result = await reverseCommission(
      String(formData.get("commissionId") || ""),
      actor!.id,
      reason,
    );
    if (!result.ok) throw new Error(result.message ?? "Could not reverse that commission");

    revalidatePath("/admin/affiliates/commissions");
    revalidatePath("/admin/affiliates");
  }

  return (
    <div>
      <Link
        href="/admin/affiliates"
        className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-600 transition-colors hover:text-brand-500"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Affiliates
      </Link>

      <header className="mb-8">
        <h1 className="font-display text-3xl font-black text-ink-950">Commissions</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-600">
          Every commission across the programme. Approving one credits the
          affiliate&apos;s ledger and makes it withdrawable; reversing one
          removes it and records the reason against the entry.
        </p>
      </header>

      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Awaiting approval"
          value={formatKobo(totals.pendingCommission)}
          emphasis={totals.pendingCommission > 0}
        />
        <StatTile label="Available" value={formatKobo(totals.approvedCommission)} />
        <StatTile label="Paid out" value={formatKobo(totals.paidCommission)} />
        <StatTile label="Reversed" value={formatKobo(totals.reversedCommission)} />
      </div>

      <div className="mb-6 flex flex-wrap gap-2">
        <FilterTab href="/admin/affiliates/commissions" active={!status}>
          All
        </FilterTab>
        {COMMISSION_STATUSES.map((s) => (
          <FilterTab
            key={s}
            href={`/admin/affiliates/commissions?status=${s}`}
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
            title="Nothing here"
            body={
              status === "pending"
                ? "No commissions are waiting for approval."
                : "No commissions match this filter."
            }
          />
        ) : (
          <>
            <Table
              caption="Commissions across the programme"
              head={[
                "Affiliate",
                "Client",
                "Payment",
                "Stage",
                "Amount",
                "Rate",
                "Commission",
                "Source",
                "Status",
                "",
              ]}
            >
              {rows.map((c) => {
                const meta =
                  COMMISSION_STATUS_META[c.status as CommissionStatus] ??
                  COMMISSION_STATUS_META.pending;

                return (
                  <Row key={c.id}>
                    <Cell label="Affiliate">
                      <Link
                        href={`/admin/affiliates/${c.affiliateId}`}
                        className="font-medium text-ink-950 hover:text-brand-500"
                      >
                        {c.affiliateName}
                      </Link>
                      <span className="block font-mono text-xs text-ink-500">
                        {c.affiliateCode}
                      </span>
                    </Cell>

                    <Cell label="Client">
                      <span className="text-xs text-ink-600">{c.customerEmail ?? "—"}</span>
                      {c.service ? (
                        <span className="block text-xs text-ink-500">{c.service}</span>
                      ) : null}
                    </Cell>

                    <Cell label="Payment">
                      <span className="font-mono text-xs text-ink-600">
                        {c.paymentReference ?? "—"}
                      </span>
                    </Cell>

                    <Cell label="Stage">
                      <span className="text-xs text-ink-600">
                        {milestoneLabelSafe(c.milestone)}
                      </span>
                    </Cell>

                    <Cell label="Amount" numeric>
                      {formatKobo(c.eligibleAmountSubunit)}
                    </Cell>
                    <Cell label="Rate" numeric>
                      {formatBps(c.rateBps)}
                    </Cell>
                    <Cell label="Commission" numeric>
                      <strong className="text-ink-950">{formatKobo(c.amountSubunit)}</strong>
                    </Cell>

                    <Cell label="Source">
                      <span className="text-xs text-ink-600">
                        {c.source === "offline" ? "Bank transfer" : "Paystack"}
                      </span>
                    </Cell>

                    <Cell label="Status">
                      <span className="inline-flex flex-col items-end gap-1 sm:items-start">
                        <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                        {c.reversalReason ? (
                          <span className="max-w-[14rem] text-right text-xs text-ink-500 sm:text-left">
                            {c.reversalReason}
                          </span>
                        ) : null}
                      </span>
                    </Cell>

                    <Cell label="">
                      {c.status === "pending" ? (
                        <div className="flex flex-wrap justify-end gap-1.5 sm:justify-start">
                          <form action={approve}>
                            <input type="hidden" name="commissionId" value={c.id} />
                            <button
                              type="submit"
                              className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                            >
                              Approve
                            </button>
                          </form>
                          <form action={reverse} className="flex gap-1.5">
                            <input type="hidden" name="commissionId" value={c.id} />
                            <input
                              name="reason"
                              required
                              placeholder="Reason"
                              className="w-24 rounded-lg border border-ink-200 bg-canvas px-2 py-1 text-xs text-ink-950 placeholder-ink-400"
                            />
                            <button
                              type="submit"
                              className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                            >
                              Reject
                            </button>
                          </form>
                        </div>
                      ) : c.status !== "reversed" ? (
                        <form action={reverse} className="flex flex-wrap justify-end gap-1.5 sm:justify-start">
                          <input type="hidden" name="commissionId" value={c.id} />
                          <input
                            name="reason"
                            required
                            placeholder="Reason"
                            className="w-24 rounded-lg border border-ink-200 bg-canvas px-2 py-1 text-xs text-ink-950 placeholder-ink-400"
                          />
                          <button
                            type="submit"
                            className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                          >
                            Reverse
                          </button>
                        </form>
                      ) : null}
                    </Cell>
                  </Row>
                );
              })}
            </Table>

            <Pagination
              basePath="/admin/affiliates/commissions"
              page={page}
              pageSize={PAGE_SIZE}
              total={
                // The commission count is not filtered by status in
                // `programmeTotals`, so paging past the first screen of a
                // filtered view uses the unfiltered total as an upper bound.
                // It over-estimates the page count rather than hiding rows,
                // which is the safe direction for a money list.
                totals.commissionCount
              }
              params={{ status }}
            />
          </>
        )}
      </Section>

      <p className="text-xs leading-relaxed text-ink-500">
        Commissions are created automatically when a payment is verified — by
        Paystack, or by an administrator confirming a bank transfer. They are
        never created from a browser redirect. Each payment can produce only one
        commission, enforced by a unique constraint in the database, so a
        repeated webhook delivery cannot pay twice.
      </p>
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

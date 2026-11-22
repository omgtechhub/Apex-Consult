import Link from "next/link";
import { revalidatePath } from "next/cache";
import { AlertTriangle, ArrowLeft, Banknote } from "lucide-react";

import { getStaffUser, can } from "@/lib/auth";
import { listWithdrawals } from "@/lib/affiliate/admin";
import { programmeTotals } from "@/lib/affiliate/ledger";
import {
  approveWithdrawal,
  markWithdrawalPaid,
  rejectWithdrawal,
} from "@/lib/affiliate/withdrawals";
import {
  WITHDRAWAL_STATUSES,
  WITHDRAWAL_STATUS_META,
  formatKobo,
  type WithdrawalStatus,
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

export const metadata = { title: "Withdrawals" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

/**
 * `/admin/affiliates/withdrawals` — the payout queue.
 * ----------------------------------------------------------------------------
 * THREE-STEP, and the steps are separate on purpose:
 *
 *   requested -> approved    "yes, we will pay this"
 *   approved  -> paid        "the transfer has been sent, here is its reference"
 *
 * Collapsing them into one button would mean an admin marks a payout complete
 * before going to the bank, and the record then says money was sent that was
 * not. Keeping them apart means the `paid` state always corresponds to a real
 * transfer with a real reference somebody can look up.
 *
 * The affiliate's current balance is shown beside each request. It is the
 * balance AFTER the request's hold, so a negative figure means the account has
 * been overpaid — exactly when an admin should stop and look rather than send
 * another transfer.
 */
export default async function AdminWithdrawalsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const user = await getStaffUser();
  if (!can(user, "manage-payouts")) return <NotPermitted what="Payout management" />;

  const params = await searchParams;
  const page = Math.max(1, Number(params.page) || 1);

  const status = WITHDRAWAL_STATUSES.includes(params.status as WithdrawalStatus)
    ? (params.status as WithdrawalStatus)
    : undefined;

  const [rows, totals] = await Promise.all([
    listWithdrawals({ status, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    programmeTotals(),
  ]);

  async function approve(formData: FormData) {
    "use server";
    const actor = await getStaffUser();
    if (!can(actor, "manage-payouts")) throw new Error("Not permitted");

    const result = await approveWithdrawal(
      String(formData.get("id") || ""),
      actor!.id,
      String(formData.get("adminNote") || "").trim() || null,
    );
    if (!result.ok) throw new Error(result.message ?? "Could not approve that request");

    revalidatePath("/admin/affiliates/withdrawals");
  }

  async function reject(formData: FormData) {
    "use server";
    const actor = await getStaffUser();
    if (!can(actor, "manage-payouts")) throw new Error("Not permitted");

    // Mandatory: the affiliate sees this on their withdrawals page, and the
    // money returning to their balance with no explanation reads as a bug.
    const reason = String(formData.get("reason") || "").trim();
    if (!reason) throw new Error("A rejection needs a reason — the affiliate is shown it");

    const result = await rejectWithdrawal(String(formData.get("id") || ""), actor!.id, reason);
    if (!result.ok) throw new Error(result.message ?? "Could not reject that request");

    revalidatePath("/admin/affiliates/withdrawals");
  }

  /**
   * Record a completed bank transfer.
   *
   * The transfer reference is required. It is the only link between our record
   * and the bank's, and a payout marked paid with no reference cannot be
   * reconciled against a statement or defended if the affiliate says it never
   * arrived.
   */
  async function markPaid(formData: FormData) {
    "use server";
    const actor = await getStaffUser();
    if (!can(actor, "manage-payouts")) throw new Error("Not permitted");

    const reference = String(formData.get("transferReference") || "").trim();
    if (!reference) throw new Error("Enter the bank's transfer reference");

    const result = await markWithdrawalPaid(
      String(formData.get("id") || ""),
      actor!.id,
      reference,
    );
    if (!result.ok) throw new Error(result.message ?? "Could not record that transfer");

    revalidatePath("/admin/affiliates/withdrawals");
    revalidatePath("/admin/affiliates/commissions");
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
        <h1 className="font-display text-3xl font-black text-ink-950">Withdrawals</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-600">
          Approve a request, send the transfer from your bank, then record the
          bank&apos;s reference here. Payouts are manual by design — there is no
          automated transfer service involved.
        </p>
      </header>

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <StatTile
          label="Awaiting approval"
          value={formatKobo(totals.withdrawalsRequested)}
          hint={`${totals.withdrawalsRequestedCount} request${totals.withdrawalsRequestedCount === 1 ? "" : "s"}`}
          emphasis={totals.withdrawalsRequestedCount > 0}
        />
        <StatTile label="Paid to date" value={formatKobo(totals.withdrawalsPaid)} />
        <StatTile
          label="Commission available"
          value={formatKobo(totals.approvedCommission)}
          hint="Across all affiliates — the programme's outstanding liability."
        />
      </div>

      <div className="mb-6 flex flex-wrap gap-2">
        <FilterTab href="/admin/affiliates/withdrawals" active={!status}>
          All
        </FilterTab>
        {WITHDRAWAL_STATUSES.map((s) => (
          <FilterTab
            key={s}
            href={`/admin/affiliates/withdrawals?status=${s}`}
            active={status === s}
          >
            {WITHDRAWAL_STATUS_META[s].label}
          </FilterTab>
        ))}
      </div>

      <Section title={status ? WITHDRAWAL_STATUS_META[status].label : "All requests"}>
        {rows.length === 0 ? (
          <EmptyState
            icon={Banknote}
            title="Nothing here"
            body={
              status === "requested"
                ? "No withdrawal requests are waiting for approval."
                : "No withdrawals match this filter."
            }
          />
        ) : (
          <>
            <Table
              caption="Withdrawal requests"
              head={[
                "Affiliate",
                "Amount",
                "Send to",
                "Balance after",
                "Requested",
                "Status",
                "Action",
              ]}
            >
              {rows.map((w) => {
                const meta =
                  WITHDRAWAL_STATUS_META[w.status as WithdrawalStatus] ??
                  WITHDRAWAL_STATUS_META.requested;

                return (
                  <Row key={w.id}>
                    <Cell label="Affiliate">
                      <Link
                        href={`/admin/affiliates/${w.affiliateId}`}
                        className="font-medium text-ink-950 hover:text-brand-500"
                      >
                        {w.affiliateName}
                      </Link>
                      <span className="block font-mono text-xs text-ink-500">
                        {w.affiliateCode}
                      </span>
                    </Cell>

                    <Cell label="Amount" numeric>
                      <strong className="text-ink-950">{formatKobo(w.amountSubunit)}</strong>
                    </Cell>

                    <Cell label="Send to">
                      {/*
                        The FULL account details, deliberately. This is the
                        screen somebody types into their banking app, and a
                        masked number here would mean opening a second page
                        and retyping from it — which is how digits get
                        transposed.
                      */}
                      <span className="text-xs text-ink-700">
                        {w.bankAccountName}
                        <span className="block font-mono text-ink-950">
                          {w.bankAccountNumber}
                        </span>
                        <span className="block text-ink-500">{w.bankName}</span>
                      </span>
                    </Cell>

                    <Cell label="Balance after" numeric>
                      {w.balanceSubunit < 0 ? (
                        <span className="inline-flex items-center gap-1 font-medium text-red-700">
                          <AlertTriangle className="h-3 w-3" aria-hidden />
                          {formatKobo(w.balanceSubunit)}
                        </span>
                      ) : (
                        <span className="text-ink-600">{formatKobo(w.balanceSubunit)}</span>
                      )}
                    </Cell>

                    <Cell label="Requested">
                      <span className="text-xs text-ink-600">
                        {w.requestedAt?.toLocaleDateString("en-NG", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        }) ?? "—"}
                      </span>
                    </Cell>

                    <Cell label="Status">
                      <span className="inline-flex flex-col items-end gap-1 sm:items-start">
                        <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                        {w.rejectionReason ? (
                          <span className="max-w-[14rem] text-right text-xs text-ink-500 sm:text-left">
                            {w.rejectionReason}
                          </span>
                        ) : null}
                        {w.transferReference ? (
                          <span className="font-mono text-xs text-ink-500">
                            {w.transferReference}
                          </span>
                        ) : null}
                      </span>
                    </Cell>

                    <Cell label="Action">
                      {w.status === "requested" ? (
                        <div className="flex flex-wrap justify-end gap-1.5 sm:justify-start">
                          <form action={approve}>
                            <input type="hidden" name="id" value={w.id} />
                            <button
                              type="submit"
                              className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                            >
                              Approve
                            </button>
                          </form>
                          <form action={reject} className="flex gap-1.5">
                            <input type="hidden" name="id" value={w.id} />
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
                      ) : w.status === "approved" ? (
                        <form
                          action={markPaid}
                          className="flex flex-wrap justify-end gap-1.5 sm:justify-start"
                        >
                          <input type="hidden" name="id" value={w.id} />
                          <input
                            name="transferReference"
                            required
                            placeholder="Bank transfer ref"
                            className="w-36 rounded-lg border border-ink-200 bg-canvas px-2 py-1 text-xs text-ink-950 placeholder-ink-400"
                          />
                          <button
                            type="submit"
                            className="rounded-lg bg-gradient-to-r from-brand-400 to-brand-500 px-2.5 py-1 text-xs font-semibold text-on-brand"
                          >
                            Mark paid
                          </button>
                        </form>
                      ) : null}
                    </Cell>
                  </Row>
                );
              })}
            </Table>

            <Pagination
              basePath="/admin/affiliates/withdrawals"
              page={page}
              pageSize={PAGE_SIZE}
              total={rows.length === PAGE_SIZE ? page * PAGE_SIZE + 1 : (page - 1) * PAGE_SIZE + rows.length}
              params={{ status }}
            />
          </>
        )}
      </Section>

      <div className="rounded-2xl border border-ink-200/60 bg-surface p-5">
        <h2 className="mb-2 font-display text-base font-bold text-ink-950">
          How the ledger handles this
        </h2>
        <ul className="space-y-2 text-sm leading-relaxed text-ink-700">
          <li>
            The amount is <strong>debited when the affiliate requests it</strong>,
            not when you pay it. That is what stops two simultaneous requests
            spending the same balance.
          </li>
          <li>
            <strong>Rejecting</strong> adds a credit entry returning the money,
            rather than deleting the debit — so the attempt stays visible in the
            history.
          </li>
          <li>
            <strong>Marking paid</strong> moves no money in the ledger. It
            settles the oldest approved commissions up to the transfer amount
            and marks them <em>paid</em>, so each payout is traceable to the
            commissions it covered.
          </li>
        </ul>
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

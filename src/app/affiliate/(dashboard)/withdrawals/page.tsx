import Link from "next/link";
import { Banknote, Landmark } from "lucide-react";

import { requireApprovedAffiliate } from "@/lib/affiliate/auth";
import { affiliateBalance, ledgerPage } from "@/lib/affiliate/ledger";
import { openWithdrawal, withdrawalPage } from "@/lib/affiliate/withdrawals";
import { getAffiliateSettings } from "@/lib/affiliate/settings";
import {
  WITHDRAWAL_STATUS_META,
  formatKobo,
  type WithdrawalStatus,
} from "@/lib/affiliate/constants";
import {
  CancelWithdrawalButton,
  WithdrawalForm,
} from "@/components/affiliate/MoneyForms";
import {
  Card,
  Cell,
  EmptyState,
  Row,
  Section,
  StatTile,
  StatusPill,
  Table,
} from "@/components/affiliate/Primitives";

export const metadata = { title: "Withdrawals" };
export const dynamic = "force-dynamic";

/**
 * `/affiliate/withdrawals` — request a payout, and see the ledger behind it.
 * ----------------------------------------------------------------------------
 * The ledger is shown to the AFFILIATE, not just to the admin, and that is a
 * deliberate choice. The commonest dispute in any affiliate programme is "my
 * balance is wrong", and the only answer that ends the conversation is a list
 * of every credit and debit with a running total. Hiding it would mean every
 * such question becomes a support thread where someone reads the figures out
 * of a database by hand.
 */
export default async function AffiliateWithdrawalsPage() {
  const affiliate = await requireApprovedAffiliate();
  if (!affiliate) return null;

  const [balance, settings, requests, open, ledger] = await Promise.all([
    affiliateBalance(affiliate.id),
    getAffiliateSettings(),
    withdrawalPage(affiliate.id, { limit: 20 }),
    openWithdrawal(affiliate.id),
    ledgerPage(affiliate.id, { limit: 25 }),
  ]);

  const hasBankDetails = !!(
    affiliate.bankName &&
    affiliate.bankAccountName &&
    affiliate.bankAccountNumber
  );

  return (
    <div>
      <header className="mb-6">
        <h1 className="font-display text-3xl font-black text-ink-950">Withdrawals</h1>
        <p className="mt-1 text-sm text-ink-600">
          Payouts are sent by bank transfer, to the account on your{" "}
          <Link href="/affiliate/bank" className="font-medium text-brand-500 hover:underline">
            bank details
          </Link>{" "}
          page.
        </p>
      </header>

      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          emphasis
          label="Available"
          value={formatKobo(balance.availableSubunit)}
          icon={Banknote}
        />
        <StatTile
          label="Awaiting payment"
          value={formatKobo(balance.inFlightSubunit)}
          hint="Requested or approved, already held off your balance."
        />
        <StatTile label="Paid out" value={formatKobo(balance.withdrawnSubunit)} />
        <StatTile
          label="Pending commission"
          value={formatKobo(balance.pendingSubunit)}
          hint="Not yet withdrawable."
        />
      </div>

      <Section
        title="Request a withdrawal"
        description={`Minimum ${formatKobo(settings.minWithdrawalSubunit)}. One request at a time.`}
      >
        <Card>
          <WithdrawalForm
            availableSubunit={balance.availableSubunit}
            minimumSubunit={settings.minWithdrawalSubunit}
            hasBankDetails={hasBankDetails}
            hasOpenRequest={!!open}
          />
        </Card>
      </Section>

      <Section title="Withdrawal history">
        {requests.length === 0 ? (
          <EmptyState
            icon={Landmark}
            title="No withdrawals yet"
            body={`Once you have ${formatKobo(settings.minWithdrawalSubunit)} available, you can request a transfer to your bank account.`}
          />
        ) : (
          <Table
            caption="Your withdrawal requests, newest first"
            head={["Requested", "Amount", "Destination", "Status", "Transfer reference", ""]}
          >
            {requests.map((w) => {
              const meta =
                WITHDRAWAL_STATUS_META[w.status as WithdrawalStatus] ??
                WITHDRAWAL_STATUS_META.requested;

              return (
                <Row key={w.id}>
                  <Cell label="Requested">
                    <time
                      dateTime={w.requestedAt?.toISOString()}
                      className="text-xs text-ink-600"
                    >
                      {w.requestedAt?.toLocaleDateString("en-NG", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      }) ?? "—"}
                    </time>
                  </Cell>

                  <Cell label="Amount" numeric>
                    <strong className="text-ink-950">{formatKobo(w.amountSubunit)}</strong>
                  </Cell>

                  <Cell label="Destination">
                    <span className="text-xs text-ink-600">
                      {w.bankName}
                      {/*
                        Only the last four digits. The full number is on the
                        bank details page behind the same session, but a
                        history table is the kind of screen people photograph
                        and send to support, so it does not need the whole
                        account number on it.
                      */}
                      {w.bankAccountNumber
                        ? ` ••••${w.bankAccountNumber.slice(-4)}`
                        : ""}
                    </span>
                  </Cell>

                  <Cell label="Status">
                    <span className="inline-flex flex-col items-end gap-1 sm:items-start">
                      <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                      {w.rejectionReason ? (
                        <span className="max-w-[16rem] text-right text-xs text-ink-500 sm:text-left">
                          {w.rejectionReason}
                        </span>
                      ) : null}
                    </span>
                  </Cell>

                  <Cell label="Transfer reference">
                    <span className="font-mono text-xs text-ink-600">
                      {w.transferReference ?? "—"}
                    </span>
                  </Cell>

                  <Cell label="">
                    {w.status === "requested" ? (
                      <CancelWithdrawalButton id={w.id} />
                    ) : null}
                  </Cell>
                </Row>
              );
            })}
          </Table>
        )}
      </Section>

      <Section
        title="Balance ledger"
        description="Every credit and debit on your account, newest first. Your available balance is the sum of this list."
      >
        {ledger.length === 0 ? (
          <EmptyState
            title="Nothing recorded yet"
            body="Entries appear here when a commission is approved or a withdrawal is requested."
          />
        ) : (
          <Table
            caption="Your balance ledger"
            head={["Date", "Entry", "Detail", "Amount", "Balance"]}
          >
            {ledger.map((e) => (
              <Row key={e.id}>
                <Cell label="Date">
                  <time dateTime={e.createdAt?.toISOString()} className="text-xs text-ink-600">
                    {e.createdAt?.toLocaleDateString("en-NG", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    }) ?? "—"}
                  </time>
                </Cell>

                <Cell label="Entry">
                  <span className="text-xs text-ink-700">{LEDGER_LABELS[e.entryType] ?? e.entryType}</span>
                </Cell>

                <Cell label="Detail">
                  <span className="text-xs text-ink-500">{e.note ?? "—"}</span>
                </Cell>

                <Cell label="Amount" numeric>
                  {/*
                    The sign is carried in the data (positive credits, negative
                    debits), so it is displayed rather than derived from the
                    entry type — the two can never disagree.
                  */}
                  <span
                    className={
                      e.amountSubunit >= 0
                        ? "font-medium text-emerald-700"
                        : "font-medium text-ink-700"
                    }
                  >
                    {e.amountSubunit >= 0 ? "+" : "−"}
                    {formatKobo(Math.abs(e.amountSubunit))}
                  </span>
                </Cell>

                <Cell label="Balance" numeric>
                  <span className="text-ink-600">{formatKobo(e.balanceAfter)}</span>
                </Cell>
              </Row>
            ))}
          </Table>
        )}
      </Section>
    </div>
  );
}

/** Ledger entry types, in the words an affiliate uses. */
const LEDGER_LABELS: Record<string, string> = {
  commission: "Commission approved",
  "commission-reversal": "Commission reversed",
  "withdrawal-hold": "Withdrawal requested",
  "withdrawal-release": "Withdrawal returned",
  adjustment: "Adjustment",
};

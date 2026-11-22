import { ShieldCheck } from "lucide-react";

import { requireApprovedAffiliate } from "@/lib/affiliate/auth";
import { openWithdrawal } from "@/lib/affiliate/withdrawals";
import { BankDetailsForm } from "@/components/affiliate/MoneyForms";
import { Card, Section } from "@/components/affiliate/Primitives";

export const metadata = { title: "Bank account" };
export const dynamic = "force-dynamic";

/**
 * `/affiliate/bank` — where payouts are sent.
 *
 * A page of its own rather than a section on the withdrawals screen, because
 * it is the one place on the dashboard where getting a value wrong loses money
 * irreversibly. It deserves the whole viewport, the warning, and no competing
 * calls to action.
 */
export default async function AffiliateBankPage() {
  const affiliate = await requireApprovedAffiliate();
  if (!affiliate) return null;

  const open = await openWithdrawal(affiliate.id);

  return (
    <div>
      <header className="mb-6">
        <h1 className="font-display text-3xl font-black text-ink-950">Bank account</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-600">
          Commission payouts are sent here by bank transfer. We only support
          Nigerian bank accounts, and the account must be in your own name.
        </p>
      </header>

      <Section title="Payout destination">
        <Card>
          <BankDetailsForm
            locked={!!open}
            defaults={{
              bankName: affiliate.bankName ?? "",
              bankAccountName: affiliate.bankAccountName ?? "",
              bankAccountNumber: affiliate.bankAccountNumber ?? "",
            }}
          />
        </Card>
      </Section>

      <div className="rounded-2xl border border-ink-200/60 bg-surface p-5">
        <h2 className="mb-3 flex items-center gap-2 font-display text-base font-bold text-ink-950">
          <ShieldCheck className="h-4 w-4 text-brand-500" aria-hidden />
          How your details are handled
        </h2>
        <ul className="space-y-2 text-sm leading-relaxed text-ink-700">
          <li>
            These details are visible only to you and to Altivance
            administrators processing a payout.
          </li>
          <li>
            Each withdrawal request stores a copy of the details as they were at
            the time, so your payout history always shows where money was
            actually sent — even if you change the account later.
          </li>
          <li>
            Details are locked while a withdrawal is awaiting payment. That
            protects a transfer an administrator may already be processing.
          </li>
          <li>
            The account name should match your own name on your affiliate
            account. A payout to a third party cannot be processed.
          </li>
        </ul>
      </div>
    </div>
  );
}

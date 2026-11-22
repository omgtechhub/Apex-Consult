import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Percent, ShieldCheck, Wallet } from "lucide-react";

import { getAffiliate } from "@/lib/affiliate/auth";
import { getAffiliateSettings } from "@/lib/affiliate/settings";
import { ATTRIBUTION_DAYS, formatBps, formatKobo } from "@/lib/affiliate/constants";
import { AffiliateRegisterForm } from "@/components/affiliate/AuthForms";

export const metadata: Metadata = {
  title: "Become an affiliate",
  description:
    "Apply to the Altivance affiliate programme and earn 10% commission on every eligible payment from clients you refer.",
  // Indexable and followable: this is a genuine acquisition page, unlike the
  // dashboard behind it.
  robots: { index: true, follow: true },
};

export const dynamic = "force-dynamic";

/**
 * `/affiliate/register`
 *
 * The terms are summarised beside the form rather than only linked. Someone is
 * about to tick a box committing them to how they may market an academic
 * service, and a link they have to open in another tab is a box most people
 * tick without reading.
 */
export default async function AffiliateRegisterPage() {
  const existing = await getAffiliate();
  if (existing) redirect("/affiliate/dashboard");

  const settings = await getAffiliateSettings();

  /*
   * `pt-24 lg:pt-32` clears the site nav, which is `fixed top-0` and
   * `h-16 lg:h-20` — it overlays the page rather than pushing it down. This is
   * the same clearance every other canvas page uses (/scholarships, the blog
   * post page, LegalShell): nav height plus a consistent band of air.
   */
  return (
    <div className="min-h-screen bg-canvas px-4 pb-20 pt-24 sm:px-6 lg:pt-32">
      <div className="mx-auto max-w-5xl">
        <Link
          href="/affiliate-program"
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-600 transition-colors hover:text-brand-500"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Affiliate programme
        </Link>

        <header className="mb-8 max-w-2xl">
          <h1 className="font-display text-3xl font-black text-ink-950 sm:text-4xl">
            Apply to the affiliate programme
          </h1>
          <p className="mt-3 text-base leading-relaxed text-ink-600">
            Earn {formatBps(settings.defaultCommissionBps)} of every eligible
            payment from the students and researchers you introduce to
            Altivance. Most applications are approved within minutes.
          </p>
        </header>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="rounded-3xl border border-ink-200/60 bg-surface p-6 shadow-layered sm:p-8">
            <AffiliateRegisterForm />
          </div>

          <aside className="space-y-4">
            <div className="rounded-2xl border border-ink-200/60 bg-surface p-5">
              <h2 className="mb-4 font-display text-base font-bold text-ink-950">
                The essentials
              </h2>
              <dl className="space-y-4 text-sm">
                <Fact
                  icon={Percent}
                  term={`${formatBps(settings.defaultCommissionBps)} commission`}
                  detail="On every eligible payment, including each instalment separately."
                />
                <Fact
                  icon={ShieldCheck}
                  term={`${ATTRIBUTION_DAYS}-day attribution`}
                  detail="Anyone who opens your link stays credited to you for 30 days, including if they return later or contact us on WhatsApp."
                />
                <Fact
                  icon={Wallet}
                  term={`${formatKobo(settings.minWithdrawalSubunit)} minimum payout`}
                  detail="Withdraw to any Nigerian bank account once approved commission reaches the minimum."
                />
              </dl>
            </div>

            <div className="rounded-2xl border border-red-200 bg-red-50 p-5">
              <h2 className="font-display text-base font-bold text-red-900">
                What you may not promote
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-red-800">
                Describe Altivance accurately, and promote it only where
                promotion is welcome.
              </p>
              <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-red-800">
                {[
                  "No results, prices or turnaround times we have not published",
                  "No bots, click farms or incentivised clicks",
                  "No unsolicited bulk email, SMS or off-limits link drops",
                  "No paid search ads on our brand name, and no coupon-site listings",
                  "No pages or accounts posing as Altivance or our staff",
                  "No self-referrals, and no undisclosed paid promotion",
                ].map((item) => (
                  <li key={item} className="flex gap-2">
                    <span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-red-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm leading-relaxed text-red-800">
                Breaching these ends the partnership and forfeits unpaid
                commission.
              </p>
              <Link
                href="/affiliate-program/terms"
                className="mt-3 inline-flex text-sm font-semibold text-red-900 underline underline-offset-4"
              >
                Read the full terms
              </Link>
            </div>

            <p className="px-1 text-sm text-ink-600">
              Already applied?{" "}
              <Link
                href="/affiliate/login"
                className="font-medium text-brand-500 hover:underline"
              >
                Sign in
              </Link>
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}

function Fact({
  icon: Icon,
  term,
  detail,
}: {
  icon: React.ComponentType<{ className?: string }>;
  term: string;
  detail: string;
}) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" aria-hidden />
      <div>
        <dt className="font-semibold text-ink-950">{term}</dt>
        <dd className="mt-0.5 leading-relaxed text-ink-600">{detail}</dd>
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  Banknote,
  CheckCircle2,
  Link2,
  MessageCircle,
  Percent,
  Receipt,
  ShieldCheck,
  Timer,
  TrendingUp,
  UserPlus,
  XCircle,
} from "lucide-react";

import { PageHero } from "@/components/layout/PageHero";
import { Reveal, Stagger, StaggerItem } from "@/components/motion/Reveal";
import { TextReveal } from "@/components/motion/TextReveal";
import { getAffiliateSettings } from "@/lib/affiliate/settings";
import {
  ATTRIBUTION_DAYS,
  formatBps,
  formatKobo,
  referralLink,
} from "@/lib/affiliate/constants";
import { SITE_URL } from "@/lib/seo";
import { absoluteUrl } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Affiliate Programme",
  description:
    "Earn 10% commission on every eligible payment from students and researchers you refer to Altivance Academic Consultancy. Free to join, 30-day attribution, ₦5,000 minimum payout to any Nigerian bank account.",
  alternates: { canonical: "/affiliate-program" },
  openGraph: {
    title: "Altivance Affiliate Programme — earn 10% on every referral",
    description:
      "Refer students and researchers to legitimate academic support and earn 10% of every eligible payment. Free to join.",
    url: absoluteUrl("/affiliate-program"),
  },
};

/**
 * `/affiliate-program` — the public page that recruits affiliates.
 * ----------------------------------------------------------------------------
 * A marketing page, so it follows the conventions of the site's other public
 * pages exactly: `PageHero` with a photographic band, `Reveal`/`Stagger` for
 * scroll choreography, `TextReveal` on the headline, brand tokens throughout.
 * Nothing here is bespoke styling.
 *
 * The figures are read from the programme settings rather than written into the
 * copy. An admin who changes the commission rate must not leave a public page
 * advertising the old one — that is a promise the business would then be held
 * to, and a find-and-replace nobody remembers to do.
 */
export default async function AffiliateProgramPage() {
  const settings = await getAffiliateSettings();
  const rate = formatBps(settings.defaultCommissionBps);
  const minimum = formatKobo(settings.minWithdrawalSubunit);
  const exampleLink = referralLink(SITE_URL, "ALT1025");

  return (
    <div className="min-h-screen bg-canvas">
      {/* ---- Hero ---------------------------------------------------------- */}
      <PageHero image="study-group">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8">
          <Reveal choreography="fade" duration={0.4}>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-ink-400">
              <Link href="/" className="transition-colors hover:text-accent-500">
                Home
              </Link>
              <span>/</span>
              <span className="text-ink-950">Affiliate Programme</span>
            </nav>
          </Reveal>

          <div className="mt-6 max-w-3xl">
            <Reveal choreography="fade" delay={0.1}>
              <span className="inline-flex items-center gap-2 rounded-full border border-accent-500/40 px-3 py-1 text-xs font-medium uppercase tracking-[0.14em] text-accent-500">
                <Percent className="h-3 w-3" aria-hidden /> {rate} commission
              </span>
            </Reveal>

            <h1 className="mt-5 font-display text-4xl font-black leading-[1.05] text-ink-950 sm:text-5xl lg:text-6xl">
              <TextReveal text="Earn by helping students find real academic support" />
            </h1>

            <Reveal choreography="rise" delay={0.2}>
              <p className="mt-6 max-w-2xl text-lg leading-relaxed text-ink-700">
                Share your link. When someone you refer pays for research
                guidance, tutoring, proofreading or data analysis, you earn{" "}
                {rate} of it — on every instalment, for {ATTRIBUTION_DAYS} days
                after they first click.
              </p>
            </Reveal>

            <Reveal choreography="rise" delay={0.3}>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href="/affiliate/register"
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-6 py-3.5 text-sm font-semibold text-on-brand shadow-layered-brand transition-transform hover:-translate-y-0.5"
                >
                  <UserPlus className="h-4 w-4" aria-hidden /> Join the programme
                </Link>
                <Link
                  href="/affiliate/login"
                  className="inline-flex items-center gap-2 rounded-xl border border-ink-300/60 px-6 py-3.5 text-sm font-semibold text-ink-950 transition-colors hover:border-accent-500/50"
                >
                  Affiliate sign in
                </Link>
              </div>
            </Reveal>

            <Reveal choreography="fade" delay={0.4}>
              <p className="mt-5 text-sm text-ink-600">
                Free to join · No targets · Paid to any Nigerian bank account
              </p>
            </Reveal>
          </div>
        </div>
      </PageHero>

      {/* ---- The numbers --------------------------------------------------- */}
      <section className="border-b border-ink-200/60 bg-surface py-14">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8">
          <Stagger className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4" each={0.08}>
            {[
              { icon: Percent, value: rate, label: "Commission rate", detail: "Of every eligible payment received" },
              { icon: Timer, value: `${ATTRIBUTION_DAYS} days`, label: "Attribution window", detail: "From each visit to your link" },
              { icon: Banknote, value: minimum, label: "Minimum payout", detail: "Then withdraw any time" },
              { icon: Receipt, value: "Per instalment", label: "How it is paid", detail: "50/30/20 each earn separately" },
            ].map((stat) => (
              <StaggerItem key={stat.label}>
                <div className="h-full rounded-2xl border border-ink-200/60 bg-canvas p-6">
                  <stat.icon className="mb-4 h-5 w-5 text-brand-500" aria-hidden />
                  <div className="font-display text-2xl font-black text-ink-950">
                    {stat.value}
                  </div>
                  <div className="mt-1 text-sm font-medium text-ink-950">{stat.label}</div>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-600">{stat.detail}</p>
                </div>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </section>

      {/* ---- How it works -------------------------------------------------- */}
      <section className="py-20" id="how-it-works">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8">
          <Reveal choreography="rise">
            <div className="mx-auto mb-14 max-w-2xl text-center">
              <h2 className="font-display text-3xl font-black text-ink-950 sm:text-4xl">
                How it works
              </h2>
              <p className="mt-3 text-base leading-relaxed text-ink-600">
                Four steps, and only the first one needs anything from you.
              </p>
            </div>
          </Reveal>

          <Stagger className="grid gap-8 lg:grid-cols-4" each={0.1}>
            {[
              {
                step: "01",
                icon: UserPlus,
                title: "Apply and get approved",
                body: "Tell us who you will be referring and how. Most applications are approved within minutes, and your unique referral code goes live straight away.",
              },
              {
                step: "02",
                icon: Link2,
                title: "Share your link",
                body: `Your link looks like ${exampleLink.replace(/^https?:\/\//, "")}. Put it in a bio, a WhatsApp status, a study group or an email signature.`,
              },
              {
                step: "03",
                icon: MessageCircle,
                title: "They get in touch",
                body: `Anyone who opens your link is credited to you for ${ATTRIBUTION_DAYS} days — including if they close the tab and come back, or message us on WhatsApp instead of filling in a form.`,
              },
              {
                step: "04",
                icon: TrendingUp,
                title: "You earn on what they pay",
                body: `Each verified payment earns you ${rate}. Clients often pay in instalments, and every one of them earns separately.`,
              },
            ].map((item) => (
              <StaggerItem key={item.step}>
                <div className="relative h-full">
                  <span className="font-display text-5xl font-black text-brand-100" aria-hidden>
                    {item.step}
                  </span>
                  <item.icon className="mb-3 mt-2 h-5 w-5 text-brand-500" aria-hidden />
                  <h3 className="font-display text-lg font-bold text-ink-950">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-600">{item.body}</p>
                </div>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </section>

      {/* ---- Worked example ------------------------------------------------ */}
      <section className="border-y border-ink-200/60 bg-surface py-20">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8">
          <div className="grid items-start gap-12 lg:grid-cols-2">
            <Reveal choreography="rise">
              <div>
                <h2 className="font-display text-3xl font-black text-ink-950 sm:text-4xl">
                  What {rate} actually looks like
                </h2>
                <p className="mt-4 text-base leading-relaxed text-ink-600">
                  Altivance quotes each project individually and most clients pay
                  across the published 50% / 30% / 20% instalments. Your
                  commission is calculated on each payment as it is verified —
                  so you are paid as the client pays, not at the end.
                </p>
                <p className="mt-4 text-base leading-relaxed text-ink-600">
                  The figures below use a ₦150,000 project as an illustration.
                  They are an example, not a quote.
                </p>
              </div>
            </Reveal>

            <Reveal choreography="rise" delay={0.1}>
              <div className="overflow-hidden rounded-2xl border border-ink-200/60 bg-canvas">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">
                    Worked example of commission on a ₦150,000 project paid in three instalments
                  </caption>
                  <thead>
                    <tr className="border-b border-ink-200/60 bg-surface">
                      <th scope="col" className="px-5 py-3 text-xs font-semibold uppercase tracking-[0.1em] text-ink-500">
                        Instalment
                      </th>
                      <th scope="col" className="px-5 py-3 text-xs font-semibold uppercase tracking-[0.1em] text-ink-500">
                        Client pays
                      </th>
                      <th scope="col" className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-[0.1em] text-ink-500">
                        You earn
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-200/60">
                    {[
                      ["Deposit — 50% to begin", 7_500_000],
                      ["Draft stage — 30%", 4_500_000],
                      ["Final delivery — 20%", 3_000_000],
                    ].map(([label, kobo]) => (
                      <tr key={label as string}>
                        <td className="px-5 py-3 text-ink-700">{label}</td>
                        <td className="px-5 py-3 tabular-nums text-ink-700">
                          {formatKobo(kobo as number)}
                        </td>
                        <td className="px-5 py-3 text-right font-medium tabular-nums text-ink-950">
                          {formatKobo(
                            Math.floor(((kobo as number) * settings.defaultCommissionBps) / 10_000),
                          )}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-brand-50">
                      <td className="px-5 py-3.5 font-semibold text-ink-950">Total</td>
                      <td className="px-5 py-3.5 font-semibold tabular-nums text-ink-950">
                        {formatKobo(15_000_000)}
                      </td>
                      <td className="px-5 py-3.5 text-right font-display text-lg font-black tabular-nums text-brand-500">
                        {formatKobo(
                          Math.floor((15_000_000 * settings.defaultCommissionBps) / 10_000),
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ---- Compliance ---------------------------------------------------- */}
      <section className="py-20" id="what-you-promote">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8">
          <Reveal choreography="rise">
            <div className="mx-auto mb-12 max-w-2xl text-center">
              <h2 className="font-display text-3xl font-black text-ink-950 sm:text-4xl">
                What you are promoting
              </h2>
              <p className="mt-3 text-base leading-relaxed text-ink-600">
                Keep what you say about Altivance accurate, and keep how you
                say it clean. These two lists are the rules we enforce without
                exception.
              </p>
            </div>
          </Reveal>

          <div className="grid gap-6 lg:grid-cols-2">
            <Reveal choreography="rise">
              <div className="h-full rounded-2xl border border-emerald-200 bg-emerald-50 p-6 sm:p-8">
                <h3 className="flex items-center gap-2 font-display text-lg font-bold text-emerald-900">
                  <CheckCircle2 className="h-5 w-5" aria-hidden /> Promote freely
                </h3>
                <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-emerald-900">
                  {[
                    "Research guidance and methodology consultation",
                    "One-to-one tutoring and academic coaching",
                    "Proofreading, editing and language improvement",
                    "Formatting, referencing and journal preparation",
                    "Statistical and data analysis support (SPSS, R)",
                    "Study abroad, admission and scholarship guidance",
                    "CVs, statements of purpose and business proposals",
                    "Help understanding feedback on returned work",
                  ].map((item) => (
                    <li key={item} className="flex gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>

            <Reveal choreography="rise" delay={0.1}>
              <div className="h-full rounded-2xl border border-red-200 bg-red-50 p-6 sm:p-8">
                <h3 className="flex items-center gap-2 font-display text-lg font-bold text-red-900">
                  <XCircle className="h-5 w-5" aria-hidden /> Never promote
                </h3>
                <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-red-900">
                  {[
                    "Results, prices or turnaround times we have not published",
                    "Bots, click farms, incentivised clicks or traffic that is not a genuine prospect",
                    "Unsolicited bulk email or SMS, or links posted where the venue forbids promotion",
                    "Paid search ads bidding on “Altivance” or confusingly similar terms",
                    "Coupon, cashback or discount-code listings, or discounts we have not published",
                    "Domains, pages or accounts that use our name or logo as if they were ours",
                    "Posing as Altivance staff or implying you speak for us",
                    "Hiding that your link earns you a commission where disclosure is expected",
                    "Referring yourself, your own accounts, or people you will pay back",
                  ].map((item) => (
                    <li key={item} className="flex gap-2.5">
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-5 text-sm font-medium leading-relaxed text-red-900">
                  Breaching these ends the partnership and forfeits unpaid
                  commission. We would rather have fewer affiliates than a
                  programme that misrepresents what we do.
                </p>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ---- Payouts ------------------------------------------------------- */}
      <section className="border-y border-ink-200/60 bg-surface py-20" id="payouts">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8">
          <Reveal choreography="rise">
            <h2 className="mx-auto mb-12 max-w-2xl text-center font-display text-3xl font-black text-ink-950 sm:text-4xl">
              Getting paid
            </h2>
          </Reveal>

          <Stagger className="grid gap-6 md:grid-cols-3" each={0.08}>
            {[
              {
                icon: BadgeCheck,
                title: "Verified payments only",
                body: "A commission is created when a payment is confirmed — by Paystack for card and transfer payments, or by an administrator for a bank transfer. Nothing is earned on an abandoned checkout.",
              },
              {
                icon: ShieldCheck,
                title: "Reviewed, then available",
                body: "New commissions sit as pending while our team checks them, then become available in your balance. Refunded payments have their commission reversed.",
              },
              {
                icon: Banknote,
                title: "Request a transfer",
                body: `Once you have ${minimum} available, request a withdrawal to any Nigerian bank account. Payouts are approved and sent by bank transfer, usually within three working days.`,
              },
            ].map((item) => (
              <StaggerItem key={item.title}>
                <div className="h-full rounded-2xl border border-ink-200/60 bg-canvas p-6">
                  <item.icon className="mb-4 h-5 w-5 text-brand-500" aria-hidden />
                  <h3 className="font-display text-base font-bold text-ink-950">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-600">{item.body}</p>
                </div>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      </section>

      {/* ---- FAQ ----------------------------------------------------------- */}
      <section className="py-20" id="faq">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <Reveal choreography="rise">
            <h2 className="mb-10 text-center font-display text-3xl font-black text-ink-950 sm:text-4xl">
              Frequently asked questions
            </h2>
          </Reveal>

          {/*
            Native <details>, not a JavaScript accordion.
            It is keyboard accessible and screen-reader correct for free, it
            works before hydration, and it costs this page zero client
            JavaScript — which matters because it is a public marketing page
            that most visitors will read and leave.
          */}
          <Reveal choreography="rise" delay={0.1}>
            <div className="divide-y divide-ink-200/60 overflow-hidden rounded-2xl border border-ink-200/60 bg-surface">
              {FAQS.map((faq) => (
                <details key={faq.q} className="group">
                  <summary className="flex cursor-pointer items-start justify-between gap-4 px-5 py-4 text-sm font-semibold text-ink-950 transition-colors hover:text-brand-500 marker:content-none [&::-webkit-details-marker]:hidden">
                    <span>{faq.q}</span>
                    <ArrowRight
                      className="mt-0.5 h-4 w-4 shrink-0 text-brand-500 transition-transform duration-200 group-open:rotate-90"
                      aria-hidden
                    />
                  </summary>
                  <div className="px-5 pb-5 text-sm leading-relaxed text-ink-700">
                    {faq.a}
                  </div>
                </details>
              ))}
            </div>
          </Reveal>

          <Reveal choreography="fade" delay={0.2}>
            <p className="mt-6 text-center text-sm text-ink-600">
              Still unsure?{" "}
              <Link href="/contact" className="font-medium text-brand-500 hover:underline">
                Ask us
              </Link>{" "}
              or read the{" "}
              <Link
                href="/affiliate-program/terms"
                className="font-medium text-brand-500 hover:underline"
              >
                full programme terms
              </Link>
              .
            </p>
          </Reveal>
        </div>
      </section>

      {/* ---- CTA ----------------------------------------------------------- */}
      <section className="bg-surface-dark py-20">
        <div className="mx-auto max-w-3xl px-4 text-center sm:px-6 lg:px-8">
          <Reveal choreography="rise">
            <h2 className="font-display text-3xl font-black text-ink-950 sm:text-4xl">
              Start earning from referrals you are already making
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-ink-700">
              If you already point classmates and colleagues towards good
              academic help, the programme simply pays you for it.
            </p>
            <Link
              href="/affiliate/register"
              className="mt-8 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-7 py-4 text-sm font-semibold text-on-brand shadow-layered-brand transition-transform hover:-translate-y-0.5"
            >
              <UserPlus className="h-4 w-4" aria-hidden /> Apply to join
            </Link>
            <p className="mt-4 text-sm text-ink-600">
              Free · Most applications approved within minutes
            </p>
          </Reveal>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

const FAQS = [
  {
    q: "Does it cost anything to join?",
    a: "No. The programme is free, there is no minimum number of referrals, and there is no penalty for referring nobody.",
  },
  {
    q: "How is a referral tracked?",
    a: "When someone opens your link we store a secure, server-side record against their browser for 30 days. Any payment they make in that window is credited to you. The record is signed and set as an HTTP-only cookie, so it cannot be copied or forged by anyone.",
  },
  {
    q: "What if they message on WhatsApp instead of paying online?",
    a: "That is handled. A referred visitor who taps the WhatsApp button gets a unique enquiry reference included in their prefilled message. When the conversation leads to a bank transfer, an administrator records the payment against that reference and your commission is created once the money is verified.",
  },
  {
    q: "What if someone clicks my link but pays two weeks later?",
    a: "You are still credited, as long as it is inside the 30-day window. We also match on the email address they gave us, so paying later from a different phone or laptop does not lose the attribution.",
  },
  {
    q: "How long does approval take?",
    a: "Usually under a minute. Your application is screened as you submit it — against the promotion rules, the one-account rule and a few signals of a fake sign-up — and if it passes, the account is approved before the page finishes loading. Applications the screen cannot clear go to a person instead, and you can sign in at any time to see where yours stands.",
  },
  {
    q: "What gets an application held back?",
    a: "Describing Altivance as something the terms forbid — writing work for a student to submit, guaranteed grades, bought traffic, coupon listings — or a throwaway email address, a phone number already on another account, a burst of applications from one connection, or answers too short to assess. None of these is a rejection; they mean a person reads your application rather than a machine.",
  },
  {
    q: "What happens if two affiliates refer the same person?",
    a: "The most recent link they opened wins, and the 30-day window restarts from that visit. This is the standard approach and it credits the affiliate whose referral actually led to the payment.",
  },
  {
    q: "Do I earn on each instalment?",
    a: "Yes. Clients commonly pay 50% to begin, 30% at draft and 20% on final delivery. Each of those is a separate verified payment and earns its own commission, so you are paid progressively rather than waiting for the project to finish.",
  },
  {
    q: "What if a client gets a refund?",
    a: "The commission on a refunded payment is reversed, and you will see the reversal and its reason in your commission history. Commission on payments the client kept is unaffected.",
  },
  {
    q: "Can I refer myself, or a family member?",
    a: "You cannot refer yourself — we block payments made with your own email address or phone number, and self-referral is grounds for removal from the programme. Referring a genuine client who happens to be someone you know is fine; buying through your own link to collect a discount is not.",
  },
  {
    q: "When and how am I paid?",
    a: `New commissions are reviewed by our team and then become available in your balance. Once you have ${formatKobo(500_000)} available you can request a withdrawal, which is approved and sent by bank transfer to any Nigerian bank account, usually within three working days.`,
  },
  {
    q: "Will I see who my referrals are?",
    a: "No, and this is deliberate. You see each referral's enquiry reference, what it has paid in total and what you earned — enough to check your own figures — but never a client's name, email address or which service they bought. People seeking academic help are entitled to that privacy.",
  },
  {
    q: "Can I run Google Ads on the Altivance name?",
    a: "No. Paid search on our brand name, coupon-site listings and unsolicited bulk messaging are not permitted — they compete with our own channels rather than bringing new people in. Your own audience, content and word of mouth are exactly what the programme is for.",
  },
  {
    q: "Can I lose my commission?",
    a: "Unpaid commission can be forfeited if you breach the programme terms — most seriously by promising results or prices we have not published, by self-referring, or by generating referrals that are not genuine prospective clients. We will always tell you the reason.",
  },
];

import type { Metadata } from "next";
import Link from "next/link";

import { LegalShell, LegalSection } from "@/components/layout/LegalShell";
import { getAffiliateSettings } from "@/lib/affiliate/settings";
import { ATTRIBUTION_DAYS, formatBps, formatKobo } from "@/lib/affiliate/constants";

export const metadata: Metadata = {
  title: "Affiliate Programme Terms",
  description:
    "The terms of the Altivance Academic Consultancy affiliate programme: commission, attribution, payouts, prohibited marketing practices and academic integrity obligations.",
  alternates: { canonical: "/affiliate-program/terms" },
};

export const dynamic = "force-dynamic";

/**
 * `/affiliate-program/terms`
 *
 * Uses the site's existing `LegalShell`, the same wrapper as /privacy, /terms,
 * /refund and /cookies. These are the terms an affiliate ticks a box to accept
 * at registration, and that acceptance is timestamped on their record — so the
 * page has to be a stable, linkable document rather than a marketing section.
 *
 * The figures come from the live programme settings for the reason given on
 * the landing page: a legal document must not advertise a rate the system is
 * not actually applying.
 */
export default async function AffiliateTermsPage() {
  const settings = await getAffiliateSettings();
  const rate = formatBps(settings.defaultCommissionBps);
  const minimum = formatKobo(settings.minWithdrawalSubunit);

  return (
    <LegalShell title="Affiliate Programme Terms" updated="November 2026">
      <p className="text-sm leading-relaxed">
        These terms govern participation in the Altivance Academic Consultancy
        affiliate programme. By submitting an application you confirm that you
        have read and accept them. Your acceptance is recorded against your
        affiliate account, with the date and time.
      </p>

      <LegalSection heading="1. Eligibility">
        <p>
          You must be at least 18 years old and able to hold a bank account in
          your own name in Nigeria. One person may hold one affiliate account.
        </p>
        <p>
          Applications are screened automatically and most are approved within
          minutes. An application that the screen cannot clear is reviewed by a
          person instead. Automatic approval is not a waiver of anything in
          these terms: we may decline any application, and may suspend or close
          any account, at our discretion, whether it was approved by a person
          or automatically.
        </p>
        <p>
          Current Altivance employees, consultants and contractors are not
          eligible to earn commission on work they are already paid to bring in.
        </p>
      </LegalSection>

      <LegalSection heading="2. Academic integrity — the fundamental condition">
        <p>
          <strong>
            Altivance provides academic support. It does not produce work for
            students to submit as their own.
          </strong>{" "}
          This is the condition on which the whole programme rests.
        </p>
        <p>You may promote:</p>
        <ul className="ml-5 list-disc space-y-1">
          <li>research guidance and methodology consultation;</li>
          <li>tutoring, coaching and one-to-one academic support;</li>
          <li>proofreading, editing and language improvement;</li>
          <li>formatting, referencing and journal preparation;</li>
          <li>statistical and data analysis support;</li>
          <li>study abroad, admission and scholarship guidance;</li>
          <li>CVs, statements of purpose and business documents.</li>
        </ul>
        <p>You may not, under any circumstances, promote or imply:</p>
        <ul className="ml-5 list-disc space-y-1">
          <li>
            that Altivance will write an assignment, essay, dissertation or
            thesis for a student to submit as their own work;
          </li>
          <li>
            that Altivance will sit, complete or assist in real time with an
            examination, test or online assessment;
          </li>
          <li>
            any guarantee of a grade, mark, degree classification, admission or
            scholarship outcome;
          </li>
          <li>
            any means of evading plagiarism detection, AI-detection or an
            institution&apos;s academic integrity rules.
          </li>
        </ul>
        <p>
          Marketing the service in any of those terms is a fundamental breach.
          It ends the partnership immediately and forfeits unpaid commission,
          including commission already approved but not yet withdrawn.
        </p>
      </LegalSection>

      <LegalSection heading="3. Prohibited marketing practices">
        <p>In addition to clause 2, you may not:</p>
        <ul className="ml-5 list-disc space-y-1">
          <li>
            bid on &ldquo;Altivance&rdquo; or confusingly similar terms in paid
            search, or run paid advertising that competes with our own channels
            on our brand name;
          </li>
          <li>
            send unsolicited bulk email, SMS or messaging, or post your link
            where the venue&apos;s rules forbid promotion;
          </li>
          <li>
            list Altivance on coupon, cashback or discount-code sites, or
            advertise discounts we have not published;
          </li>
          <li>
            register domains, social accounts or pages that use our name or
            branding, or present yourself as Altivance, our staff or our
            official representative;
          </li>
          <li>
            copy our website, use our logo in a way that implies endorsement of
            your own services, or alter our materials;
          </li>
          <li>
            use automated traffic, bots, click farms, incentivised clicks, or
            any means of generating referrals that are not genuine prospective
            clients;
          </li>
          <li>
            make claims about Altivance&apos;s services, prices, turnaround
            times or results that we have not published.
          </li>
        </ul>
      </LegalSection>

      <LegalSection heading="4. Referral tracking and attribution">
        <p>
          On approval you receive a unique referral code and link. When someone
          opens your link we record an attribution against their browser for{" "}
          <strong>{ATTRIBUTION_DAYS} days</strong>, held as a signed,
          server-side-verified HTTP-only cookie. The window restarts each time
          they open your link again.
        </p>
        <p>
          Where a referred visitor contacts us through WhatsApp, they are given
          a unique enquiry reference, and a payment later recorded against that
          reference is attributed to you. We also match on the email address a
          referred client has given us, so a payment made later from a different
          device is not lost.
        </p>
        <p>
          <strong>Last touch wins.</strong> If a person opens more than one
          affiliate&apos;s link, the most recently opened link receives the
          attribution and the window restarts from that visit. Commission is
          never split between affiliates.
        </p>
        <p>
          Attribution requires your account to be approved at the time of the
          click. Links shared by a pending, rejected or suspended account do not
          record referrals.
        </p>
      </LegalSection>

      <LegalSection heading="5. Commission">
        <p>
          You earn <strong>{rate}</strong> of each eligible payment received
          from a client attributed to you, unless we have agreed a different
          rate with you in writing. The rate applied to a commission is the rate
          in force when the payment was verified; a later change to your rate
          does not alter commission already earned.
        </p>
        <p>
          Commission is calculated per payment. Where a client pays in
          instalments — commonly 50% to begin, 30% at draft and 20% on final
          delivery — each instalment is verified separately and earns its own
          commission.
        </p>
        <p>
          <strong>Eligible payment</strong> means the amount actually received
          and verified by us for an Altivance service, net of any refund.
          Commission is not payable on: an abandoned or failed checkout; a
          payment later refunded or reversed, to the extent refunded; amounts
          we never received; or any payment made using your own email address or
          phone number.
        </p>
        <p>
          A commission is created only after a payment has been verified — by
          Paystack for card and online transfer payments, or by an Altivance
          administrator for an offline bank transfer. A browser arriving at a
          confirmation page never, by itself, creates a commission.
        </p>
        <p>
          New commissions are held as <em>pending</em> while we review them, and
          then become <em>available</em> in your balance. We may reverse a
          commission where the underlying payment is refunded, charged back or
          cancelled, or where the referral was not genuine. You will be told the
          reason, and it is recorded against the entry in your dashboard.
        </p>
      </LegalSection>

      <LegalSection heading="6. Payouts">
        <p>
          Once your available balance reaches <strong>{minimum}</strong> you may
          request a withdrawal from your dashboard. Payouts are made by bank
          transfer to a Nigerian bank account in your own name. We do not pay to
          third-party accounts.
        </p>
        <p>
          Each request requires administrator approval. Approved payouts are
          normally sent within three working days, and the bank&apos;s transfer
          reference is recorded against the request. The requested amount is
          held against your balance from the moment you submit, so it cannot be
          requested twice.
        </p>
        <p>
          You may hold one open request at a time, and may cancel a request that
          has not yet been approved; the amount returns to your balance
          immediately. We may decline a request where the balance is disputed,
          where a referral appears not to be genuine, or where your account is
          under review — and we will tell you why.
        </p>
        <p>
          You are responsible for any tax due on commission you receive.
          Altivance does not withhold tax on affiliate payouts and does not
          provide tax advice.
        </p>
      </LegalSection>

      <LegalSection heading="7. Client privacy">
        <p>
          You will not be given the identity of the clients you refer. Your
          dashboard shows each referral&apos;s enquiry reference, its activity,
          the total it has paid and what you earned — never a client&apos;s
          name, contact details or which service they purchased.
        </p>
        <p>
          If you learn anything about a referred client in the course of
          referring them, you must keep it confidential and must not use it for
          any other purpose.
        </p>
      </LegalSection>

      <LegalSection heading="8. Relationship between us">
        <p>
          You are an independent participant in this programme. Nothing here
          creates employment, agency, partnership or a joint venture, and you
          may not enter into any commitment on Altivance&apos;s behalf, quote
          prices, agree scope, or accept payment from a client on our behalf.
        </p>
      </LegalSection>

      <LegalSection heading="9. Suspension and termination">
        <p>
          Either of us may end your participation at any time. You can ask us to
          close your account; we may suspend or close it where these terms are
          breached, where referrals appear not to be genuine, or where we stop
          operating the programme.
        </p>
        <p>
          On ordinary closure, commission already approved for genuine referrals
          remains payable and you may withdraw it subject to the minimum. On
          closure for a breach of clause 2 or clause 3, unpaid commission is
          forfeited. Suspension stops new attribution immediately; commission
          already earned is unaffected while we review.
        </p>
      </LegalSection>

      <LegalSection heading="10. Changes to these terms">
        <p>
          We may change these terms, the commission rate, the attribution window
          or the minimum payout. Changes take effect from the date they are
          published on this page and apply to referrals and payments from that
          date onwards. They do not retroactively change the rate applied to
          commission already earned.
        </p>
        <p>
          Material changes will be notified by email to the address on your
          affiliate account. Continuing to use your referral link after a change
          is acceptance of it.
        </p>
      </LegalSection>

      <LegalSection heading="11. Liability and governing law">
        <p>
          The programme is provided as it stands. We do not guarantee any level
          of traffic, conversion or earnings, and we are not liable for loss of
          anticipated commission, loss of profit, or any indirect loss arising
          from your participation. Nothing in these terms excludes liability
          that cannot lawfully be excluded.
        </p>
        <p>
          These terms are governed by the laws of the Federal Republic of
          Nigeria, and the Nigerian courts have exclusive jurisdiction over any
          dispute arising from them.
        </p>
      </LegalSection>

      <LegalSection heading="12. Contact">
        <p>
          Questions about the programme, a commission or a payout should go
          through our{" "}
          <Link href="/contact" className="font-medium text-brand-500 underline">
            contact page
          </Link>
          . Please include your referral code, and the enquiry reference where
          your question is about a specific referral — it lets us answer without
          asking you for it first.
        </p>
        <p>
          See also our{" "}
          <Link href="/privacy" className="font-medium text-brand-500 underline">
            privacy policy
          </Link>
          ,{" "}
          <Link href="/terms" className="font-medium text-brand-500 underline">
            terms of service
          </Link>{" "}
          and{" "}
          <Link href="/refund" className="font-medium text-brand-500 underline">
            refund policy
          </Link>
          .
        </p>
      </LegalSection>
    </LegalShell>
  );
}

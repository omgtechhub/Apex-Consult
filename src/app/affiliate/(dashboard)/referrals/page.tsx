import Link from "next/link";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { MessageCircle, Users } from "lucide-react";

import { db } from "@/db";
import { referralAttributions } from "@/db/schema";
import { requireApprovedAffiliate } from "@/lib/affiliate/auth";
import { getAffiliateSettings } from "@/lib/affiliate/settings";
import { formatKobo } from "@/lib/affiliate/constants";
import {
  Cell,
  EmptyState,
  Pagination,
  Row,
  Section,
  StatusPill,
  Table,
} from "@/components/affiliate/Primitives";
import { cn } from "@/lib/utils";

export const metadata = { title: "Referrals" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

/**
 * `/affiliate/referrals` — who the affiliate has sent, and what happened.
 * ----------------------------------------------------------------------------
 * WHAT THIS PAGE DELIBERATELY DOES NOT SHOW: the client's name, email, phone
 * number, or which service they bought.
 *
 * That is a privacy boundary, not an omission. The client contracted with
 * Altivance, not with the person who shared a link, and an affiliate
 * programme that hands over a list of named students and what academic help
 * they bought would be indefensible — these are people seeking help with their
 * studies, and that is sensitive by nature.
 *
 * What the affiliate gets instead is everything they legitimately need to
 * verify their own earnings: the enquiry reference, when the referral landed,
 * whether it converted, and how much it has paid in total. Enough to check
 * the maths, not enough to identify anyone.
 */
export default async function AffiliateReferralsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; filter?: string }>;
}) {
  const affiliate = await requireApprovedAffiliate();
  if (!affiliate) return null;

  const params = await searchParams;
  const page = Math.max(1, Number(params.page) || 1);
  const convertedOnly = params.filter === "converted";
  const settings = await getAffiliateSettings();

  const where = convertedOnly
    ? and(
        eq(referralAttributions.affiliateId, affiliate.id),
        isNotNull(referralAttributions.convertedAt),
      )
    : eq(referralAttributions.affiliateId, affiliate.id);

  const [rows, totalRow] = await Promise.all([
    db
      .select({
        id: referralAttributions.id,
        enquiryRef: referralAttributions.enquiryRef,
        landingPath: referralAttributions.landingPath,
        clickCount: referralAttributions.clickCount,
        whatsappClicks: referralAttributions.whatsappClicks,
        lastEnquiryChannel: referralAttributions.lastEnquiryChannel,
        status: referralAttributions.status,
        convertedAt: referralAttributions.convertedAt,
        expiresAt: referralAttributions.expiresAt,
        createdAt: referralAttributions.createdAt,
        /**
         * Total verified revenue from this lead, in kobo.
         *
         * `status = 'success'` only — a pending or failed payment has produced
         * no money and must not appear as though it has.
         */
        revenueSubunit: sql<number>`COALESCE((
          SELECT SUM(p.amount_subunit) FROM payments p
          WHERE p.referral_attribution_id = ${referralAttributions.id}
            AND p.status = 'success'
        ), 0)::int`,
        paymentCount: sql<number>`(
          SELECT COUNT(*) FROM payments p
          WHERE p.referral_attribution_id = ${referralAttributions.id}
            AND p.status = 'success'
        )::int`,
        /**
         * The attribution window, computed in POSTGRES rather than from
         * `Date.now()` during render.
         *
         * Two reasons, and both matter. React's `react-hooks/purity` rule
         * rejects `Date.now()` in a component body, because a render that
         * reads the clock is not a pure function of its props and can produce
         * different output on the server and on the client. And the window is
         * already enforced in SQL everywhere else in this module, so deriving
         * it here from the browser's idea of "now" would mean the page could
         * disagree with the attribution engine about whether a referral is
         * still live.
         *
         * `now()` is the database's clock, which is the same clock every other
         * expiry check in this feature uses.
         */
        isExpired: sql<boolean>`(${referralAttributions.expiresAt} <= now())`,
        daysLeft: sql<number>`GREATEST(
          0,
          CEIL(EXTRACT(EPOCH FROM (${referralAttributions.expiresAt} - now())) / 86400)
        )::int`,
      })
      .from(referralAttributions)
      .where(where)
      .orderBy(desc(referralAttributions.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ n: sql<number>`count(*)::int` }).from(referralAttributions).where(where),
  ]);

  const total = totalRow[0]?.n ?? 0;

  return (
    <div>
      <header className="mb-6">
        <h1 className="font-display text-3xl font-black text-ink-950">Referrals</h1>
        <p className="mt-1 text-sm text-ink-600">
          Everyone who has opened your link. Each is attributed to you for{" "}
          {settings.attributionDays} days from their most recent visit.
        </p>
      </header>

      <div className="mb-6 flex gap-2">
        <FilterTab href="/affiliate/referrals" active={!convertedOnly}>
          All referrals
        </FilterTab>
        <FilterTab href="/affiliate/referrals?filter=converted" active={convertedOnly}>
          Converted only
        </FilterTab>
      </div>

      <Section
        title={convertedOnly ? "Converted referrals" : "All referrals"}
        description="For privacy, clients are identified only by their enquiry reference — never by name or email."
      >
        {rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title={convertedOnly ? "No conversions yet" : "No referrals yet"}
            body={
              convertedOnly
                ? "A referral converts when someone you referred makes their first verified payment."
                : "Share your referral link and the people who open it will appear here."
            }
            action={
              <Link
                href="/affiliate/dashboard"
                className="inline-flex rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-4 py-2.5 text-sm font-semibold text-on-brand shadow-layered-brand"
              >
                Get your referral link
              </Link>
            }
          />
        ) : (
          <>
            <Table
              caption="Your referrals, newest first"
              head={["Reference", "First visit", "Activity", "Window", "Revenue", "Status"]}
            >
              {rows.map((r) => {
                const expired = r.isExpired;
                const converted = !!r.convertedAt;

                return (
                  <Row key={r.id}>
                    <Cell label="Reference">
                      <span className="font-mono text-xs font-medium text-ink-800">
                        {r.enquiryRef}
                      </span>
                    </Cell>

                    <Cell label="First visit">
                      <time
                        dateTime={r.createdAt?.toISOString()}
                        className="text-xs text-ink-600"
                      >
                        {r.createdAt?.toLocaleDateString("en-NG", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        }) ?? "—"}
                      </time>
                    </Cell>

                    <Cell label="Activity">
                      <span className="inline-flex flex-wrap items-center gap-2 text-xs text-ink-600">
                        <span className="tabular-nums">
                          {r.clickCount} {r.clickCount === 1 ? "visit" : "visits"}
                        </span>
                        {r.whatsappClicks > 0 ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <MessageCircle className="h-3 w-3" aria-hidden />
                            {r.whatsappClicks}
                          </span>
                        ) : null}
                      </span>
                    </Cell>

                    <Cell label="Window">
                      {converted ? (
                        <span className="text-xs text-ink-500">—</span>
                      ) : expired ? (
                        <span className="text-xs text-ink-500">Closed</span>
                      ) : (
                        <span className="text-xs tabular-nums text-ink-600">
                          {Math.max(1, r.daysLeft)}{" "}
                          {Math.max(1, r.daysLeft) === 1 ? "day" : "days"} left
                        </span>
                      )}
                    </Cell>

                    <Cell label="Revenue" numeric>
                      {r.revenueSubunit > 0 ? (
                        <span>
                          {formatKobo(r.revenueSubunit)}
                          {r.paymentCount > 1 ? (
                            <span className="ml-1 text-xs text-ink-500">
                              ({r.paymentCount} payments)
                            </span>
                          ) : null}
                        </span>
                      ) : (
                        <span className="text-ink-500">—</span>
                      )}
                    </Cell>

                    <Cell label="Status">
                      {converted ? (
                        <StatusPill tone="positive">Converted</StatusPill>
                      ) : expired ? (
                        <StatusPill tone="neutral">Window closed</StatusPill>
                      ) : r.lastEnquiryChannel ? (
                        <StatusPill tone="brand">In conversation</StatusPill>
                      ) : (
                        <StatusPill tone="warning">Visited</StatusPill>
                      )}
                    </Cell>
                  </Row>
                );
              })}
            </Table>

            <Pagination
              basePath="/affiliate/referrals"
              page={page}
              pageSize={PAGE_SIZE}
              total={total}
              params={{ filter: convertedOnly ? "converted" : undefined }}
            />
          </>
        )}
      </Section>

      <div className="rounded-2xl border border-ink-200/60 bg-surface p-5">
        <h2 className="mb-2 font-display text-base font-bold text-ink-950">
          How attribution works
        </h2>
        <ul className="space-y-2 text-sm leading-relaxed text-ink-700">
          <li>
            <strong className="text-ink-950">Visited</strong> — someone opened
            your link. They are attributed to you for {settings.attributionDays}{" "}
            days.
          </li>
          <li>
            <strong className="text-ink-950">In conversation</strong> — they have
            contacted us, by WhatsApp or through a form, carrying your reference.
          </li>
          <li>
            <strong className="text-ink-950">Converted</strong> — they have made
            a verified payment, and your commission has been created.
          </li>
          <li>
            <strong className="text-ink-950">Window closed</strong> — more than{" "}
            {settings.attributionDays} days passed with no payment. If they open
            your link again, a new window starts.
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

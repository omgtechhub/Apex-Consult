import "server-only";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, gt, isNull, desc, sql } from "drizzle-orm";

import { db } from "@/db";
import { affiliates, referralAttributions, referralClicks } from "@/db/schema";

import {
  ENQUIRY_COOKIE,
  ENQUIRY_REF_PATTERN,
  REFERRAL_COOKIE,
  REFERRAL_CODE_PATTERN,
} from "./constants";
import { generateEnquiryRef } from "./codes";
import { hashIp, readSignedCookie, signCookieValue } from "./secret";
import { getAffiliateSettings } from "./settings";
import { rateLimit } from "./rate-limit";

/**
 * Referral attribution.
 * ----------------------------------------------------------------------------
 * The chain this module maintains, end to end:
 *
 *   a visitor clicks  https://altivance.com.ng/?ref=ALT1025
 *     -> src/proxy.ts sends them to /api/affiliate/ref (Node), which calls
 *        `recordReferralLanding()` below
 *     -> an attribution row is created (or an existing one refreshed)
 *     -> two cookies are set: a signed HTTP-only token, and the plain
 *        enquiry reference the WhatsApp buttons read
 *     -> the visitor is redirected to the clean URL and browses normally
 *     -> whatever they do next — pay online, or message WhatsApp and pay by
 *        transfer weeks later — resolves back to that one row
 *
 * WHY A REDIRECT HOP AT ALL
 *
 * Setting an HTTP-only cookie requires a response we control, and a React
 * Server Component cannot write one: cookies can only be set from a route
 * handler, a Server Action, or the proxy. The proxy runs on the Edge runtime
 * where `pg` is unavailable, so it cannot record the click. One hop through a
 * Node route handler is therefore the only arrangement where the cookie and
 * the click are written by the same request — and it is what every affiliate
 * network does, for the same reason.
 *
 * The cost is paid ONLY by visitors arriving on a referral link. Ordinary
 * traffic never touches this module: the proxy matcher requires a `ref`
 * query parameter, so for everyone else there is no Edge invocation, no
 * redirect, and no query.
 *
 * LAST TOUCH WINS
 *
 * If a visitor arrives on affiliate A's link and later on affiliate B's, B
 * gets the attribution and the window restarts. Last-touch is the industry
 * norm, it is what the affiliate doing the work that converted expects, and
 * it is the only model that does not require explaining a split to two people.
 */

/* -------------------------------------------------------------------------- */
/*  Cookie helpers                                                           */
/* -------------------------------------------------------------------------- */

type CookieWrite = {
  name: string;
  value: string;
  options: {
    httpOnly: boolean;
    sameSite: "lax";
    secure: boolean;
    path: string;
    expires: Date;
  };
};

/**
 * `SameSite=Lax`, not `Strict`.
 *
 * The entire point is that the cookie survives arrival from somewhere else —
 * an Instagram bio, a WhatsApp status, a tweet. `Strict` withholds the cookie
 * on exactly those cross-site navigations, so the attribution would be set and
 * then invisible on the very next request. `Lax` sends it on top-level GETs,
 * which is what a click on a link is.
 *
 * `secure` follows NODE_ENV so the cookie still works over plain HTTP in
 * development and on a LAN address during device testing — a `secure` cookie
 * is silently dropped on `http://`, which would make referrals appear broken
 * on a phone for no visible reason.
 */
function cookieWrites(visitorToken: string, enquiryRef: string, expiresAt: Date) {
  const secure = process.env.NODE_ENV === "production";

  const writes: CookieWrite[] = [
    {
      name: REFERRAL_COOKIE,
      value: signCookieValue(visitorToken, expiresAt),
      options: { httpOnly: true, sameSite: "lax", secure, path: "/", expires: expiresAt },
    },
    {
      // Readable by JavaScript BY DESIGN — see the note on ENQUIRY_COOKIE in
      // constants.ts. It carries the reference and nothing else, so reading it
      // confers no ability to claim a referral.
      name: ENQUIRY_COOKIE,
      value: enquiryRef,
      options: { httpOnly: false, sameSite: "lax", secure, path: "/", expires: expiresAt },
    },
  ];

  return writes;
}

/* -------------------------------------------------------------------------- */
/*  Landing                                                                  */
/* -------------------------------------------------------------------------- */

export type LandingResult = {
  /** Where to send the browser next — always a site-relative path. */
  destination: string;
  cookies: CookieWrite[];
  /** Null when the code was unknown, malformed, or not an approved affiliate. */
  attribution: { id: string; enquiryRef: string; affiliateId: string } | null;
};

/**
 * Validates `?ref=`, records the click, and returns the cookies to set.
 *
 * An unknown or unapproved code is NOT an error the visitor ever sees. They
 * get the page they asked for, with no cookie — a mistyped link from a flyer
 * should not greet a prospective client with a failure, and confirming which
 * codes exist would let anyone enumerate the affiliate list.
 */
export async function recordReferralLanding(input: {
  code: string;
  destination: string;
  ip: string | null;
  userAgent: string | null;
  referer: string | null;
  /** The signed cookie already on the request, if the visitor has been here. */
  existingCookie: string | undefined;
}): Promise<LandingResult> {
  const destination = safeDestination(input.destination);
  const code = input.code.trim().toUpperCase();

  // Format-checked BEFORE any query, so junk in a query string never reaches
  // the database. `?ref=<script>` is a request for the homepage, nothing more.
  if (!REFERRAL_CODE_PATTERN.test(code)) {
    return { destination, cookies: [], attribution: null };
  }

  const [affiliate] = await db
    .select({ id: affiliates.id, status: affiliates.status })
    .from(affiliates)
    .where(eq(affiliates.referralCode, code))
    .limit(1);

  // Only an approved affiliate earns attribution. A pending application's link
  // is inert, and a suspended affiliate stops accruing immediately — which is
  // what "suspend" has to mean for it to be a real sanction.
  if (!affiliate || affiliate.status !== "approved") {
    return { destination, cookies: [], attribution: null };
  }

  const settings = await getAffiliateSettings();
  const expiresAt = new Date(Date.now() + settings.attributionDays * 864e5);
  const ipHash = hashIp(input.ip);
  const referrerHost = hostOf(input.referer);

  /**
   * Click-count inflation guard.
   *
   * Without it, an affiliate can hold F5 on their own link and report
   * thousands of clicks. One click per code per IP per five minutes is well
   * inside normal human behaviour and makes refresh-spamming pointless. The
   * attribution itself is still created or refreshed — only the *click row* is
   * suppressed, because the relationship is real even if the traffic is not.
   *
   * Best-effort by nature (see rate-limit.ts). Clicks are a vanity metric; no
   * money follows from them, so a per-instance counter is the right cost.
   */
  const countable = rateLimit(`click:${code}:${ipHash ?? "anon"}`, 1, 5 * 60_000).ok;

  /* ---- Does this visitor already have a live attribution? ---------------- */

  const existingToken = readSignedCookie(input.existingCookie);

  if (existingToken) {
    const [existing] = await db
      .select({
        id: referralAttributions.id,
        affiliateId: referralAttributions.affiliateId,
        enquiryRef: referralAttributions.enquiryRef,
      })
      .from(referralAttributions)
      .where(eq(referralAttributions.visitorToken, existingToken))
      .limit(1);

    if (existing && existing.affiliateId === affiliate.id) {
      // Same affiliate, returning visitor: extend the window and count the
      // click. The enquiry reference is kept, so a client who was given it on
      // WhatsApp last week can still quote it.
      await db
        .update(referralAttributions)
        .set({
          expiresAt,
          clickCount: sql`${referralAttributions.clickCount} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(referralAttributions.id, existing.id));

      if (countable) {
        await db.insert(referralClicks).values({
          affiliateId: affiliate.id,
          referralCode: code,
          attributionId: existing.id,
          landingPath: destination.slice(0, 500),
          referrerHost,
          ipHash,
          userAgent: input.userAgent?.slice(0, 500) ?? null,
          isUnique: false,
        });
      }

      return {
        destination,
        cookies: cookieWrites(existingToken, existing.enquiryRef, expiresAt),
        attribution: {
          id: existing.id,
          enquiryRef: existing.enquiryRef,
          affiliateId: affiliate.id,
        },
      };
    }

    // A different affiliate's link, or a cookie whose row has since been
    // deleted. Either way a fresh attribution is created below — last touch
    // wins — and the old row is left intact as history.
  }

  /* ---- New attribution --------------------------------------------------- */

  // 32 bytes, base64url: 256 bits of entropy in a 43-character cookie. Long
  // enough that guessing a live token is not a strategy.
  const visitorToken = randomBytes(32).toString("base64url");
  const enquiryRef = await generateEnquiryRef();

  const [created] = await db
    .insert(referralAttributions)
    .values({
      affiliateId: affiliate.id,
      visitorToken,
      enquiryRef,
      expiresAt,
      landingPath: destination.slice(0, 500),
      referrerHost,
      clickCount: 1,
    })
    .returning({ id: referralAttributions.id });

  if (countable && created) {
    await db.insert(referralClicks).values({
      affiliateId: affiliate.id,
      referralCode: code,
      attributionId: created.id,
      landingPath: destination.slice(0, 500),
      referrerHost,
      ipHash,
      userAgent: input.userAgent?.slice(0, 500) ?? null,
      isUnique: true,
    });
  }

  return {
    destination,
    cookies: cookieWrites(visitorToken, enquiryRef, expiresAt),
    attribution: created
      ? { id: created.id, enquiryRef, affiliateId: affiliate.id }
      : null,
  };
}

/* -------------------------------------------------------------------------- */
/*  Reading an attribution                                                   */
/* -------------------------------------------------------------------------- */

export type ResolvedAttribution = {
  id: string;
  affiliateId: string;
  enquiryRef: string;
  affiliateEmail: string;
  affiliatePhone: string | null;
  affiliateStatus: string;
  commissionRateBps: number | null;
};

/**
 * The live attribution for the current request, from its cookie.
 *
 * Returns null when there is no cookie, the cookie is forged or expired, the
 * row is gone, the window has closed, or the affiliate is no longer approved.
 * Each of those is a legitimate "not attributed" rather than an error, so they
 * collapse to one answer the callers can act on without a decision tree.
 */
export async function currentAttribution(): Promise<ResolvedAttribution | null> {
  const jar = await cookies();
  const token = readSignedCookie(jar.get(REFERRAL_COOKIE)?.value);
  if (!token) return null;

  return attributionByToken(token);
}

export async function attributionByToken(
  token: string,
): Promise<ResolvedAttribution | null> {
  const [row] = await db
    .select({
      id: referralAttributions.id,
      affiliateId: referralAttributions.affiliateId,
      enquiryRef: referralAttributions.enquiryRef,
      affiliateEmail: affiliates.email,
      affiliatePhone: affiliates.phone,
      affiliateStatus: affiliates.status,
      commissionRateBps: affiliates.commissionRateBps,
    })
    .from(referralAttributions)
    .innerJoin(affiliates, eq(affiliates.id, referralAttributions.affiliateId))
    .where(
      and(
        eq(referralAttributions.visitorToken, token),
        // The window is enforced in SQL, not in JavaScript after the fact, so
        // an expired attribution cannot be used by a caller that forgets to
        // check it.
        gt(referralAttributions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (!row) return null;
  if (row.affiliateStatus !== "approved") return null;

  return row;
}

/**
 * The enquiry-reference fallback, for a payment recorded by staff.
 *
 * The reference is a LOOKUP KEY, never evidence: this returns the affiliate
 * recorded on that row, so quoting someone else's reference credits the
 * affiliate who actually earned it, not whoever typed it.
 */
export async function attributionByEnquiryRef(
  ref: string,
): Promise<ResolvedAttribution | null> {
  const normalised = ref.trim().toUpperCase();
  if (!ENQUIRY_REF_PATTERN.test(normalised)) return null;

  const [row] = await db
    .select({
      id: referralAttributions.id,
      affiliateId: referralAttributions.affiliateId,
      enquiryRef: referralAttributions.enquiryRef,
      affiliateEmail: affiliates.email,
      affiliatePhone: affiliates.phone,
      affiliateStatus: affiliates.status,
      commissionRateBps: affiliates.commissionRateBps,
    })
    .from(referralAttributions)
    .innerJoin(affiliates, eq(affiliates.id, referralAttributions.affiliateId))
    .where(eq(referralAttributions.enquiryRef, normalised))
    .limit(1);

  // No expiry check here, deliberately. An admin recording a bank transfer is
  // reconciling something that already happened, often days after the window
  // closed, and the window is about what a *browser* may claim — not about
  // what a human reviewer can see in front of them.
  if (!row || row.affiliateStatus !== "approved") return null;
  return row;
}

/**
 * The email fallback: a client who arrived through a referral, talked to us,
 * and later paid from a different device or browser.
 *
 * Only matches attributions still inside their window, and only ones already
 * tied to this email address by a form submission or by an admin — so it
 * cannot invent a link, only re-find one that was already recorded.
 */
export async function attributionByEmail(
  rawEmail: string,
): Promise<ResolvedAttribution | null> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return null;

  const [row] = await db
    .select({
      id: referralAttributions.id,
      affiliateId: referralAttributions.affiliateId,
      enquiryRef: referralAttributions.enquiryRef,
      affiliateEmail: affiliates.email,
      affiliatePhone: affiliates.phone,
      affiliateStatus: affiliates.status,
      commissionRateBps: affiliates.commissionRateBps,
    })
    .from(referralAttributions)
    .innerJoin(affiliates, eq(affiliates.id, referralAttributions.affiliateId))
    .where(
      and(
        eq(referralAttributions.clientEmail, email),
        gt(referralAttributions.expiresAt, new Date()),
      ),
    )
    // Most recent wins, consistent with last-touch.
    .orderBy(desc(referralAttributions.updatedAt))
    .limit(1);

  if (!row || row.affiliateStatus !== "approved") return null;
  return row;
}

/* -------------------------------------------------------------------------- */
/*  Self-referral                                                            */
/* -------------------------------------------------------------------------- */

/**
 * True when a payer is, or is plausibly, the affiliate being credited.
 *
 * Self-referral is the cheapest fraud in any affiliate programme: register,
 * buy through your own link, pocket 10% off your own invoice. Blocking it on
 * email and phone catches the lazy version outright. It cannot catch someone
 * using a second email address — nothing automatic can — which is exactly why
 * commissions land as `pending` and a human approves them.
 */
export function isSelfReferral(
  attribution: Pick<ResolvedAttribution, "affiliateEmail" | "affiliatePhone">,
  payer: { email?: string | null; phone?: string | null },
): boolean {
  const payerEmail = payer.email?.trim().toLowerCase();
  if (payerEmail && payerEmail === attribution.affiliateEmail.trim().toLowerCase()) {
    return true;
  }

  // Compared on digits only: `+2348012345678`, `08012345678` and
  // `0801 234 5678` are one phone number, and a check that treats them as
  // three is no check at all.
  const digits = (v: string | null | undefined) => v?.replace(/\D/g, "").slice(-10) ?? "";
  const payerPhone = digits(payer.phone);

  return payerPhone.length === 10 && payerPhone === digits(attribution.affiliatePhone);
}

/* -------------------------------------------------------------------------- */
/*  Enquiries                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Records that a referred visitor made contact.
 *
 * Called when the WhatsApp button is used, and from the contact and booking
 * forms. Identity fields are only ever *filled in*, never overwritten — the
 * first time a lead gives their name and email is the strongest signal, and a
 * later form submitted with a typo should not replace it.
 */
export async function recordEnquiry(input: {
  attributionId: string;
  channel: "whatsapp" | "contact" | "booking" | "payment";
  name?: string | null;
  email?: string | null;
  phone?: string | null;
}): Promise<void> {
  const now = new Date();
  const email = input.email?.trim().toLowerCase() || null;

  await db
    .update(referralAttributions)
    .set({
      lastEnquiryAt: now,
      lastEnquiryChannel: input.channel,
      updatedAt: now,
      ...(input.channel === "whatsapp"
        ? { whatsappClicks: sql`${referralAttributions.whatsappClicks} + 1` }
        : {}),
      // `COALESCE(existing, new)` keeps the first value that was captured.
      ...(input.name ? { clientName: sql`COALESCE(${referralAttributions.clientName}, ${input.name})` } : {}),
      ...(email ? { clientEmail: sql`COALESCE(${referralAttributions.clientEmail}, ${email})` } : {}),
      ...(input.phone ? { clientPhone: sql`COALESCE(${referralAttributions.clientPhone}, ${input.phone})` } : {}),
    })
    .where(eq(referralAttributions.id, input.attributionId));
}

/**
 * Attaches identity to the CURRENT request's attribution, if there is one.
 *
 * This is the hook the existing contact and booking forms call. It is a no-op
 * for ordinary visitors — one signature check on a cookie that is not there —
 * so the forms behave exactly as before for everyone who did not arrive on a
 * referral link.
 *
 * It never throws. A failure to record a referral touch must not fail a
 * contact form: the enquiry is the thing the business needs, the attribution
 * is bookkeeping, and the bookkeeping can be repaired by hand.
 */
export async function tagCurrentVisitorEnquiry(input: {
  channel: "whatsapp" | "contact" | "booking" | "payment";
  name?: string | null;
  email?: string | null;
  phone?: string | null;
}): Promise<{ enquiryRef: string } | null> {
  try {
    const attribution = await currentAttribution();
    if (!attribution) return null;

    await recordEnquiry({ attributionId: attribution.id, ...input });
    return { enquiryRef: attribution.enquiryRef };
  } catch (error) {
    console.error("[affiliate] could not record a referral enquiry:", error);
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Forces a redirect target to be a path on this site.
 *
 * `?to=` arrives in a URL anyone can craft, so without this the referral
 * endpoint would be an open redirect: `/?ref=ALT1025` pointing at an attacker's
 * phishing page, hosted behind our own domain's reputation. Protocol-relative
 * `//evil.com` is the form people forget — it is not caught by checking for
 * `http`, and the browser treats it as absolute.
 */
export function safeDestination(raw: string | null | undefined): string {
  if (!raw) return "/";

  let value = raw.trim();
  if (!value.startsWith("/")) return "/";
  if (value.startsWith("//")) return "/";
  // A backslash is normalised to a forward slash by some browsers, so `/\evil`
  // would also leave the site.
  if (/^\/[\\]/.test(value)) return "/";

  // Never bounce back into the tracking endpoint, which would loop.
  if (value.startsWith("/api/affiliate/ref") || value.startsWith("/r/")) return "/";

  // Strip any `ref` parameter so the clean URL is actually clean — otherwise
  // the redirect lands back on a URL the proxy matches, and loops.
  try {
    const url = new URL(value, "https://placeholder.invalid");
    url.searchParams.delete("ref");
    value = `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }

  return value.slice(0, 500) || "/";
}

/** Host only. A full referring URL can carry a search query or a session id. */
function hostOf(referer: string | null | undefined): string | null {
  if (!referer) return null;
  try {
    return new URL(referer).host.slice(0, 255) || null;
  } catch {
    return null;
  }
}

/**
 * The count of attributions an affiliate has that are still inside their
 * window and have not converted — "live leads" on the dashboard.
 */
export async function liveLeadCount(affiliateId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(referralAttributions)
    .where(
      and(
        eq(referralAttributions.affiliateId, affiliateId),
        gt(referralAttributions.expiresAt, new Date()),
        isNull(referralAttributions.convertedAt),
      ),
    );

  return row?.n ?? 0;
}

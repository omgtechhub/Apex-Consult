import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, gt } from "drizzle-orm";

import { db } from "@/db";
import { affiliates, affiliateSessions } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/auth";

import type { AffiliateStatus } from "./constants";

/**
 * Affiliate authentication.
 * ----------------------------------------------------------------------------
 * A deliberate mirror of `src/lib/auth.ts`, reusing its `hashPassword` and
 * `verifyPassword` directly rather than reimplementing scrypt. One hashing
 * implementation means one place for a parameter change (and one place where a
 * timing-safe comparison either is or is not used).
 *
 * What is NOT shared is the session table, the cookie name, and the resolver.
 * That separation is the point:
 *
 *   - An affiliate session can never satisfy `getStaffUser()`, because that
 *     function joins `sessions` to `users` and an affiliate exists in neither.
 *     There is no role flag to get wrong, no query that could accidentally
 *     return an affiliate where a staff member was expected, and no single
 *     cookie whose compromise crosses the boundary.
 *   - The two cookies have different names, so holding both — an admin who is
 *     also testing an affiliate account — works without either clobbering the
 *     other.
 *
 * This is the same reasoning the schema gives for keeping `clients` out of
 * `users`, applied to a third party type.
 */

export const AFFILIATE_SESSION_COOKIE = "altivance_affiliate_session";

/**
 * 30 days, against 7 for staff.
 *
 * A staff session is a key to other people's data and should expire quickly.
 * An affiliate session reaches one person's own earnings, and affiliates check
 * in every few weeks — a 7-day expiry would mean re-authenticating almost
 * every visit, which trains people to pick memorable passwords.
 */
const SESSION_DAYS = 30;

export type AffiliateAccount = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  referralCode: string;
  status: AffiliateStatus;
  commissionRateBps: number | null;
  bankName: string | null;
  bankAccountName: string | null;
  bankAccountNumber: string | null;
  statusReason: string | null;
  createdAt: Date | null;
};

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

/* -------------------------------------------------------------------------- */
/*  Sessions                                                                 */
/* -------------------------------------------------------------------------- */

/** Issues a session and sets the cookie. Returns the raw token for tests. */
export async function createAffiliateSession(
  affiliateId: string,
  userAgent?: string | null,
): Promise<string> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 864e5);

  await db.insert(affiliateSessions).values({
    affiliateId,
    // Only the digest is stored, so a database dump yields no usable cookies.
    tokenHash: digest(token),
    userAgent: userAgent?.slice(0, 500) ?? null,
    expiresAt,
  });

  await db
    .update(affiliates)
    .set({ lastLoginAt: new Date() })
    .where(eq(affiliates.id, affiliateId));

  const jar = await cookies();
  jar.set(AFFILIATE_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });

  return token;
}

/**
 * The signed-in affiliate, whatever their status.
 *
 * Returns pending, rejected and suspended accounts too, so the dashboard can
 * explain the situation instead of bouncing someone to a login page that
 * accepts their correct password and then does nothing visible. Callers that
 * need an *active* affiliate use `requireApprovedAffiliate()` below.
 *
 * The expiry is enforced in the SQL predicate, not checked afterwards, so a
 * caller cannot forget it.
 */
export async function getAffiliate(): Promise<AffiliateAccount | null> {
  const jar = await cookies();
  const token = jar.get(AFFILIATE_SESSION_COOKIE)?.value;
  if (!token) return null;

  const rows = await db
    .select({
      id: affiliates.id,
      name: affiliates.name,
      email: affiliates.email,
      phone: affiliates.phone,
      referralCode: affiliates.referralCode,
      status: affiliates.status,
      commissionRateBps: affiliates.commissionRateBps,
      bankName: affiliates.bankName,
      bankAccountName: affiliates.bankAccountName,
      bankAccountNumber: affiliates.bankAccountNumber,
      statusReason: affiliates.statusReason,
      createdAt: affiliates.createdAt,
    })
    .from(affiliateSessions)
    .innerJoin(affiliates, eq(affiliates.id, affiliateSessions.affiliateId))
    .where(
      and(
        eq(affiliateSessions.tokenHash, digest(token)),
        gt(affiliateSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  return { ...row, status: row.status as AffiliateStatus };
}

export async function destroyAffiliateSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(AFFILIATE_SESSION_COOKIE)?.value;

  if (token) {
    await db.delete(affiliateSessions).where(eq(affiliateSessions.tokenHash, digest(token)));
  }

  jar.delete(AFFILIATE_SESSION_COOKIE);
}

/**
 * Revokes every session for one affiliate.
 *
 * Called when an admin suspends or rejects an account. Without this, a
 * suspended affiliate keeps a working session for up to 30 days: `getAffiliate`
 * would still resolve them, and although every money path re-checks the status,
 * leaving a live session for a suspended account is a surprise waiting to be
 * found by whichever code path forgets to check.
 */
export async function revokeAffiliateSessions(affiliateId: string): Promise<void> {
  await db.delete(affiliateSessions).where(eq(affiliateSessions.affiliateId, affiliateId));
}

/* -------------------------------------------------------------------------- */
/*  Credentials                                                              */
/* -------------------------------------------------------------------------- */

export type SignInResult =
  | { ok: true; affiliate: { id: string; status: AffiliateStatus } }
  | { ok: false; reason: "invalid-credentials" };

/**
 * Checks an email and password.
 *
 * A wrong password and an unknown email give the SAME answer, and both do the
 * same amount of work: the no-such-account branch still runs a scrypt
 * verification against a dummy hash. Returning early would make "no such
 * account" measurably faster than "wrong password", which turns this endpoint
 * into an account-enumeration oracle — and the email addresses it would leak
 * belong to people who signed up to promote the business.
 *
 * Status is NOT checked here. A pending affiliate authenticates successfully
 * and then sees "we are still reviewing your application", which is the honest
 * answer; conflating it with a credential failure would have them resetting a
 * password that works.
 */
export async function signInAffiliate(
  email: string,
  password: string,
): Promise<SignInResult> {
  const [row] = await db
    .select({
      id: affiliates.id,
      status: affiliates.status,
      passwordHash: affiliates.passwordHash,
    })
    .from(affiliates)
    .where(eq(affiliates.email, email.trim().toLowerCase()))
    .limit(1);

  // A real scrypt hash of a value nobody holds. Verifying against it costs the
  // same as a genuine check, which is the whole point.
  const DUMMY_HASH =
    "0000000000000000000000000000000000000000000000000000000000000000:" +
    "0".repeat(128);

  const matches = await verifyPassword(password, row?.passwordHash ?? DUMMY_HASH);

  if (!row || !matches) return { ok: false, reason: "invalid-credentials" };

  return { ok: true, affiliate: { id: row.id, status: row.status as AffiliateStatus } };
}

/** Re-exported so callers never import two hashing modules. */
export { hashPassword };

/* -------------------------------------------------------------------------- */
/*  Guards                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * The affiliate, only if they are approved.
 *
 * Every route that reads earnings or moves money calls this rather than
 * `getAffiliate()`, so suspension takes effect on the next request without
 * each route remembering to compare a status string.
 */
export async function requireApprovedAffiliate(): Promise<AffiliateAccount | null> {
  const affiliate = await getAffiliate();
  if (!affiliate || affiliate.status !== "approved") return null;
  return affiliate;
}

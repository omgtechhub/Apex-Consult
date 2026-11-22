import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * The server-side key that signs referral cookies and salts IP hashes.
 * ----------------------------------------------------------------------------
 * WHY SIGN A COOKIE AT ALL
 *
 * The referral cookie holds an opaque random token that is looked up in the
 * database, so a forged value would simply fail to match a row. Signing is
 * still worth the twelve lines, for two reasons:
 *
 *   - Without a signature, an attacker can probe the endpoint with guessed
 *     tokens and learn from the response whether a token exists. With one,
 *     an unsigned value is rejected before any query runs, so the database is
 *     never used as an oracle.
 *   - A signature is also what makes the *expiry* trustworthy. The expiry is
 *     carried in the cookie so the common case — a visitor whose window has
 *     closed — costs no database round trip at all; unsigned, that expiry
 *     would be editable by the person it constrains.
 *
 * WHERE THE KEY COMES FROM
 *
 * `AFFILIATE_COOKIE_SECRET` when it is set, which is what production should
 * use. When it is not, the key is derived from `DATABASE_URL` with a fixed
 * label, and that fallback is deliberate rather than lazy:
 *
 *   - `DATABASE_URL` is already a server secret, is already required for the
 *     app to boot at all, and is already set in every environment. So the
 *     derived key is a genuine secret, not a hardcoded default.
 *   - Without a fallback, the entire affiliate module would be dead on arrival
 *     in development and after any deploy that forgot one variable — and the
 *     failure would appear as "referrals are not being tracked", which is
 *     almost impossible to attribute to a missing env var.
 *
 * The practical difference is that the derived key changes if the database URL
 * changes (a credential rotation, a move to a new Neon branch), which
 * invalidates referral cookies already in browsers. Attribution rows survive —
 * only the cookies pointing at them are lost — but visitors mid-window would
 * need to click a referral link again. Setting the explicit variable avoids
 * that, which is why README-AFFILIATES.md asks for it in production.
 */
function signingKey(): string {
  const explicit = process.env.AFFILIATE_COOKIE_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;

  const databaseUrl = process.env.DATABASE_URL?.trim();

  if (!databaseUrl) {
    // Unreachable in a running app — `src/db/index.ts` throws at import time
    // without this. Stated explicitly so the failure names its own cause if
    // this module is ever used outside the app (a script, a test).
    throw new Error(
      "Affiliate tracking needs AFFILIATE_COOKIE_SECRET or DATABASE_URL to be set.",
    );
  }

  return createHash("sha256")
    .update(`altivance:affiliate:v1:${databaseUrl}`)
    .digest("hex");
}

/** True when an explicit secret is configured. Surfaced on the admin screen. */
export function hasExplicitCookieSecret(): boolean {
  const explicit = process.env.AFFILIATE_COOKIE_SECRET?.trim();
  return !!explicit && explicit.length >= 16;
}

/** HMAC-SHA256, hex, truncated to 32 chars to keep the cookie small. */
function sign(payload: string): string {
  return createHmac("sha256", signingKey()).update(payload).digest("hex").slice(0, 32);
}

/**
 * Packs a value and its expiry into a signed cookie string:
 *   `<value>.<expiryMs>.<signature>`
 *
 * The value is restricted to characters that cannot collide with the `.`
 * separator, so the format cannot be confused by a crafted value.
 */
export function signCookieValue(value: string, expiresAt: Date): string {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("A signed cookie value must be URL-safe base64 characters only");
  }

  const expiry = String(expiresAt.getTime());
  return `${value}.${expiry}.${sign(`${value}.${expiry}`)}`;
}

/**
 * Unpacks and verifies. Returns null for anything that is not a currently
 * valid, correctly signed cookie — a forgery, a truncation, or an expiry that
 * has passed.
 *
 * Compared with `timingSafeEqual`: this runs on a public endpoint, and `===`
 * short-circuits on the first differing byte, which leaks how much of a
 * guessed signature was right.
 */
export function readSignedCookie(raw: string | undefined | null): string | null {
  if (!raw) return null;

  const parts = raw.split(".");
  if (parts.length !== 3) return null;

  const [value, expiry, signature] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(value) || !/^\d+$/.test(expiry)) return null;

  const expiresAt = Number(expiry);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return null;

  const expected = Buffer.from(sign(`${value}.${expiry}`), "utf8");
  const received = Buffer.from(signature, "utf8");

  // `timingSafeEqual` throws on a length mismatch, which would itself leak the
  // expected length. Check first and fail closed.
  if (expected.length !== received.length) return null;
  if (!timingSafeEqual(expected, received)) return null;

  return value;
}

/**
 * A stable, non-reversible handle on a visitor's IP.
 *
 * Salted with the same server key, so the digests cannot be recomputed from a
 * leaked table by anyone who does not also hold the key. Used only to notice
 * one machine clicking its own link repeatedly; never displayed, never joined
 * to anything personal.
 */
export function hashIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  return createHmac("sha256", signingKey()).update(`ip:${ip}`).digest("hex");
}

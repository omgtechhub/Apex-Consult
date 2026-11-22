import { NextRequest, NextResponse } from "next/server";

import { createAffiliateSession, signInAffiliate } from "@/lib/affiliate/auth";
import { autoApproveAffiliate } from "@/lib/affiliate/auto-approve";
import { affiliateLoginSchema } from "@/lib/affiliate/schemas";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/affiliate/rate-limit";

export const runtime = "nodejs";

/**
 * Affiliate sign-in.
 *
 * Rate limited on BOTH the IP and the email address, because the two attacks
 * are different shapes and one limit does not cover the other:
 *
 *   - one IP, many emails    credential stuffing. Caught by the IP limit.
 *   - many IPs, one email    a targeted brute force from a botnet. Caught only
 *                            by the per-email limit.
 *
 * The per-email bucket is keyed on the submitted address whether or not an
 * account exists, so the limiter itself does not become the enumeration oracle
 * that `signInAffiliate` is careful not to be.
 */
export async function POST(request: NextRequest) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  const parsed = affiliateLoginSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter your email address and password" },
      { status: 422 },
    );
  }

  const { email, password } = parsed.data;
  const ip = clientIp(request) ?? "anon";

  const byIp = rateLimit(`affiliate-login-ip:${ip}`, 10, 15 * 60_000);
  if (!byIp.ok) {
    return tooManyRequests(byIp, "Too many sign-in attempts. Please wait and try again.");
  }

  const byEmail = rateLimit(`affiliate-login-email:${email}`, 6, 15 * 60_000);
  if (!byEmail.ok) {
    return tooManyRequests(byEmail, "Too many sign-in attempts for this account. Please wait and try again.");
  }

  const result = await signInAffiliate(email, password);

  if (!result.ok) {
    // One message for both "no such account" and "wrong password". See the
    // note on `signInAffiliate`.
    return NextResponse.json(
      { error: "That email address and password do not match." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  /**
   * A session is issued whatever the status, including `pending`.
   *
   * The dashboard layout then shows the status screen. The alternative —
   * refusing the login — tells someone with a correct password that their
   * password is wrong, and they reset it, and it still does not work.
   *
   * Nothing is reachable with a non-approved session: every data route calls
   * `requireApprovedAffiliate()`, which fails closed.
   */
  await createAffiliateSession(result.affiliate.id, request.headers.get("user-agent"));

  /**
   * Re-screen a pending account at sign-in.
   *
   * This is the second of the three trigger points described in
   * `@/lib/affiliate/auto-approve` — and the one that makes the five-minute
   * promise hold without a scheduler. It catches:
   *
   *   - an application whose hold window has since elapsed;
   *   - one that registered while automatic approval was switched off;
   *   - one whose screening threw at registration.
   *
   * It costs one query on a path that already performs several, runs only for
   * a pending account, and cannot override a human: the update requires the
   * status still to be `pending`.
   *
   * The status in the response is re-read from the outcome, so someone whose
   * account is approved by this very call is sent to the dashboard rather than
   * to a status screen that would be stale the moment it rendered.
   */
  let status = result.affiliate.status;

  if (status === "pending") {
    try {
      const decision = await autoApproveAffiliate(result.affiliate.id);
      if (decision.outcome === "approved") status = "approved";
    } catch (error) {
      console.error("[affiliate] automated screening failed at sign-in:", error);
    }
  }

  return NextResponse.json(
    { success: true, status },
    { headers: { "Cache-Control": "no-store" } },
  );
}

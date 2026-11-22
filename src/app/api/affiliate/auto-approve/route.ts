import { NextRequest, NextResponse } from "next/server";

import { sweepPendingAffiliates } from "@/lib/affiliate/auto-approve";
import { getStaffUser, can } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The automated-approval backstop.
 * ----------------------------------------------------------------------------
 * Screens every pending application in one pass. It is NOT how approval
 * normally happens — registration, sign-in and the status screen each run the
 * screen on the request path, so an applicant who is present gets a verdict
 * without this endpoint existing (the reasoning is in
 * `@/lib/affiliate/auto-approve`).
 *
 * What it is for:
 *
 *   - applications nobody has come back to look at, where a hold window
 *     elapsed while the tab was closed;
 *   - re-screening the queue after the rules or the settings change;
 *   - a scheduler, if one is ever available. Vercel's Hobby plan allows one
 *     cron run per day, which is useless as a five-minute mechanism but a
 *     perfectly good safety net, and that is exactly the role this plays.
 *
 * It is therefore safe to call on any cadence, or never. Nothing about the
 * five-minute promise depends on it.
 *
 * AUTHENTICATION
 *
 * Either a signed-in staff member with `manage-affiliates`, or the shared
 * secret in `AFFILIATE_CRON_SECRET` as a bearer token. Two routes in, because
 * a scheduler has no session and a human has no reason to hold the secret.
 *
 * With no secret configured, the bearer route is closed rather than open. An
 * endpoint that grants approval must not become callable by anyone the moment
 * an environment variable is forgotten.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.AFFILIATE_CRON_SECRET?.trim();
  const presented = request.headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "")
    .trim();

  /**
   * Length-checked before comparison, and compared in constant time, because
   * `===` short-circuits on the first differing byte and this endpoint can be
   * called repeatedly from outside.
   */
  const bearerOk =
    !!secret &&
    secret.length >= 16 &&
    !!presented &&
    presented.length === secret.length &&
    timingSafeEqualStrings(presented, secret);

  if (!bearerOk) {
    const user = await getStaffUser();

    if (!can(user, "manage-affiliates")) {
      return NextResponse.json(
        { error: "Not authorised" },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }
  }

  const limit = Number(new URL(request.url).searchParams.get("limit") ?? "50");

  try {
    const tally = await sweepPendingAffiliates(Number.isFinite(limit) ? limit : 50);

    return NextResponse.json(
      { success: true, ...tally },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[affiliate] the pending sweep failed:", error);

    return NextResponse.json(
      { error: "The sweep could not be completed." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

/**
 * GET answers the same as POST for a scheduler that can only issue GETs.
 *
 * Vercel Cron issues GET, as do most free uptime pingers, and an endpoint that
 * only accepts POST is one a scheduler silently fails against. The work is
 * idempotent — screening an already-screened application changes nothing — so
 * there is no semantic objection to it being reachable by GET.
 */
export const GET = POST;

/** Constant-time comparison of two equal-length strings. */
function timingSafeEqualStrings(a: string, b: string): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

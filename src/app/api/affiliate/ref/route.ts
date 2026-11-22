import { NextRequest, NextResponse } from "next/server";

import { REFERRAL_COOKIE } from "@/lib/affiliate/constants";
import { recordReferralLanding, safeDestination } from "@/lib/affiliate/attribution";
import { clientIp } from "@/lib/affiliate/rate-limit";

/**
 * The referral landing endpoint.
 * ----------------------------------------------------------------------------
 * Reached in one of two ways:
 *
 *   /?ref=ALT1025   via the proxy redirect (the published link format)
 *   /r/ALT1025      via the short-link route, which calls the same function
 *
 * It validates the code, creates or refreshes the attribution, records the
 * click, sets the two cookies, and sends the visitor to where they were going.
 *
 * ALWAYS A REDIRECT, NEVER AN ERROR PAGE. A bad code, a suspended affiliate, a
 * database that is down — every one of them ends with the visitor on the page
 * they asked for. A prospective client who followed a link from a flyer must
 * never see a tracking failure; the referral is our bookkeeping problem, and
 * the page is what they came for.
 */

// `pg` and `node:crypto` are both unavailable on the Edge runtime. This is the
// Node half of the arrangement described in `src/proxy.ts`.
export const runtime = "nodejs";

// The cookie written here must never be served from a cache, and the response
// depends on a cookie the visitor already has.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("c") ?? "";
  // Sanitised against open redirects — see `safeDestination`.
  const to = safeDestination(request.nextUrl.searchParams.get("to"));

  try {
    const result = await recordReferralLanding({
      code,
      destination: to,
      ip: clientIp(request),
      userAgent: request.headers.get("user-agent"),
      referer: request.headers.get("referer"),
      existingCookie: request.cookies.get(REFERRAL_COOKIE)?.value,
    });

    const response = NextResponse.redirect(
      new URL(result.destination, request.nextUrl.origin),
      302,
    );

    for (const cookie of result.cookies) {
      response.cookies.set(cookie.name, cookie.value, cookie.options);
    }

    // Belt and braces alongside the 302: a cached referral redirect would
    // hand one visitor's attribution cookie to the next.
    response.headers.set("Cache-Control", "no-store, max-age=0");
    // This URL only ever exists as a hop. Keeping it out of the index stops a
    // crawler from treating it as a page and attributing a click to a bot.
    response.headers.set("X-Robots-Tag", "noindex, nofollow");

    return response;
  } catch (error) {
    // The visitor still gets their page. See the note at the top.
    console.error("[affiliate] referral landing failed:", error);

    const response = NextResponse.redirect(new URL(to, request.nextUrl.origin), 302);
    response.headers.set("Cache-Control", "no-store, max-age=0");
    return response;
  }
}

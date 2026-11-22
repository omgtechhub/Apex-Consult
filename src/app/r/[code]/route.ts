import { NextRequest, NextResponse } from "next/server";

import { REFERRAL_COOKIE } from "@/lib/affiliate/constants";
import { recordReferralLanding, safeDestination } from "@/lib/affiliate/attribution";
import { clientIp } from "@/lib/affiliate/rate-limit";

/**
 * Short referral links: `altivance.com.ng/r/ALT1025`.
 * ----------------------------------------------------------------------------
 * The same attribution as `/?ref=ALT1025`, in a form that fits an Instagram
 * bio, a printed flyer or a WhatsApp status without wrapping — and that
 * survives being read out loud, which the query-string form does not.
 *
 * It also needs no proxy hop: this IS a Node route handler, so it
 * validates, records and sets cookies in the one request the visitor makes.
 * That makes it the faster of the two links by a whole redirect, which is why
 * the dashboard offers it alongside the long form.
 *
 * `?to=` is honoured so an affiliate can point a short link at a specific
 * page — `/r/ALT1025?to=/services/project-writing` — and still be credited.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params;
  const to = safeDestination(request.nextUrl.searchParams.get("to"));

  try {
    const result = await recordReferralLanding({
      code: decodeURIComponent(code ?? ""),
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

    response.headers.set("Cache-Control", "no-store, max-age=0");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");

    return response;
  } catch (error) {
    console.error("[affiliate] short-link landing failed:", error);
    const response = NextResponse.redirect(new URL(to, request.nextUrl.origin), 302);
    response.headers.set("Cache-Control", "no-store, max-age=0");
    return response;
  }
}

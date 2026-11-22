import { NextRequest, NextResponse } from "next/server";

/**
 * The ONLY job of this proxy is to route a referral click to a handler that can
 * actually write to the database.
 * ----------------------------------------------------------------------------
 * `proxy.ts`, NOT `middleware.ts`. Next 16 renamed this file convention and
 * builds now warn that `middleware` is deprecated. The export is named `proxy`;
 * the `config.matcher` semantics, including `has`, are unchanged.
 *
 * WHY THERE IS A PROXY AT ALL
 *
 * The published referral link is `https://www.altivance.com.ng/?ref=ALT1025`,
 * so the tracking has to happen on a request for an ordinary page. Setting an
 * HTTP-only cookie needs a response we control, and a React Server Component
 * cannot write one — cookies can only be set from a route handler, a Server
 * Action, or middleware. So something has to intercept that request.
 *
 * WHY IT DOES NOT DO THE WORK ITSELF
 *
 * This file runs on the Edge runtime, where `pg` and `node:crypto` do not
 * exist. It could set a cookie but could not record the click, validate the
 * code against the affiliate table, or create the attribution row. This is the
 * same constraint documented on `src/app/admin/(app)/layout.tsx`, which is why
 * the staff auth check is a server layout rather than running here.
 *
 * So this file redirects to `/api/affiliate/ref`, which runs on Node, does all
 * four things in one request, and redirects on to the clean URL.
 *
 * WHY THIS COSTS ORDINARY VISITORS NOTHING
 *
 * The `matcher` below requires a `ref` query parameter. Next compiles that
 * condition into the routing manifest and evaluates it BEFORE invoking this
 * function, so a request without `?ref=` never runs this code, never starts an
 * Edge function, and is not redirected. Adding a proxy file does not, on its
 * own, put a function in front of the site — the matcher decides that, and
 * this one is as narrow as the feature allows.
 *
 * The cost to a referred visitor is two redirects on their first request only.
 * That is the standard shape of an affiliate link everywhere, and it buys a
 * clean canonical URL: the `?ref=` parameter is stripped, so search engines
 * never index a referral-tagged duplicate of the homepage.
 */

export function proxy(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("ref");

  // Defensive: the matcher guarantees the parameter is present, but a
  // malformed one should fall through to the page rather than bounce through
  // the tracking endpoint for nothing.
  if (!code || code.length > 32) {
    return NextResponse.next();
  }

  /**
   * The destination carries the path AND the remaining query string, so a
   * campaign link like `/?ref=ALT1025&utm_source=ig` keeps its UTM parameters
   * through the hop. Dropping them would make the affiliate programme
   * invisible to whatever analytics the business adds later.
   */
  const destination = new URL(request.nextUrl);
  destination.searchParams.delete("ref");

  const target = new URL("/api/affiliate/ref", request.nextUrl.origin);
  target.searchParams.set("c", code);
  target.searchParams.set(
    "to",
    `${destination.pathname}${destination.search}${destination.hash}`,
  );

  // 302, not 307 or 308. A referral landing is not a permanent redirect and
  // must never be cached by a browser or a CDN — the next visitor needs their
  // own attribution row, not this one's.
  return NextResponse.redirect(target, 302);
}

export const config = {
  matcher: [
    {
      /**
       * Every path EXCEPT Next internals, the API surface and static files.
       *
       * `_next` is excluded because a referral parameter on a chunk request is
       * meaningless; `api` because an API call carrying `?ref=` must reach its
       * route, not be redirected; and any path containing a `.` because that is
       * a file — an image, a font, `robots.txt` — and redirecting those would
       * break them.
       */
      source: "/((?!api/|_next/|_vercel/|.*\\.).*)",
      /**
       * THIS is what makes the proxy free for ordinary traffic. Without it,
       * every request on the site would invoke this function to discover that
       * it has no `ref` parameter.
       */
      has: [{ type: "query", key: "ref" }],
    },
  ],
};

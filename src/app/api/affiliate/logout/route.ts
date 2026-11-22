import { NextRequest, NextResponse } from "next/server";

import { destroyAffiliateSession } from "@/lib/affiliate/auth";
import { resolveOrigin } from "@/lib/site-url";

export const runtime = "nodejs";

/**
 * Sign-out, as a form POST — the same shape as `/api/admin/signout`.
 *
 * POST rather than GET, and a form rather than a fetch, for two reasons: a GET
 * sign-out can be triggered by any image tag on any page, and a plain form
 * works with JavaScript disabled, which a sign-out button of all things should.
 *
 * The session row is deleted, not just the cookie dropped. Clearing only the
 * cookie leaves a valid token in the database that anyone who captured it can
 * still replay for the remainder of its 30 days.
 *
 * The redirect origin comes from the request via `resolveOrigin`, not from a
 * constant. Signing out on a phone during LAN testing must return to that
 * phone's address, not to `localhost` — the same reasoning the Paystack
 * callback URL follows in `src/lib/site-url.ts`.
 */
export async function POST(request: NextRequest) {
  await destroyAffiliateSession();

  return NextResponse.redirect(`${resolveOrigin(request)}/affiliate/login`, {
    // 303, so the browser follows with a GET. A 302 on a POST leaves older
    // clients re-POSTing to the login page.
    status: 303,
    headers: { "Cache-Control": "no-store" },
  });
}

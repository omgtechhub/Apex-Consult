import { NextRequest, NextResponse } from "next/server";

import { enquiryBeaconSchema } from "@/lib/affiliate/schemas";
import { currentAttribution, recordEnquiry } from "@/lib/affiliate/attribution";
import { clientIp, rateLimit } from "@/lib/affiliate/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The WhatsApp / contact beacon.
 * ----------------------------------------------------------------------------
 * Fired when a referred visitor opens WhatsApp, so the admin can see that a
 * referred lead made contact even though the conversation itself happens
 * entirely off-site.
 *
 * THE IMPORTANT PROPERTY: attribution comes from the HTTP-only cookie on the
 * request and NEVER from the body. The body carries only which channel was
 * used. So this endpoint cannot be used to claim a referral — posting to it
 * without a valid signed cookie does nothing at all, and posting to it with
 * one records a touch against the attribution that cookie already belonged to.
 *
 * It answers 204 in every case, including "no attribution", "rate limited" and
 * "something broke". The visitor is mid-navigation to WhatsApp when this
 * fires; an error response would do nothing except appear in their console,
 * and a non-2xx would have `sendBeacon` retry a request nobody is waiting for.
 */

const NO_CONTENT = new NextResponse(null, {
  status: 204,
  headers: { "Cache-Control": "no-store" },
});

export async function POST(request: NextRequest) {
  try {
    /**
     * Twenty beacons per IP per five minutes.
     *
     * A referred visitor clicking three or four WhatsApp topics is normal; two
     * hundred is a loop. The counter it protects (`whatsapp_clicks`) is a
     * signal for the admin, not a basis for payment, so a best-effort limit is
     * proportionate.
     */
    const limit = rateLimit(`affiliate-enquiry:${clientIp(request) ?? "anon"}`, 20, 5 * 60_000);
    if (!limit.ok) return NO_CONTENT;

    const attribution = await currentAttribution();

    // The ordinary case for the vast majority of visitors: no referral cookie,
    // nothing to record. One signature check, no query, no write.
    if (!attribution) return NO_CONTENT;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NO_CONTENT;
    }

    const parsed = enquiryBeaconSchema.safeParse(body);
    if (!parsed.success) return NO_CONTENT;

    await recordEnquiry({
      attributionId: attribution.id,
      channel: parsed.data.channel,
    });

    return NO_CONTENT;
  } catch (error) {
    console.error("[affiliate] enquiry beacon failed:", error);
    return NO_CONTENT;
  }
}

/**
 * The enquiry reference for the current visitor, if they have one.
 *
 * Read by the WhatsApp components on mount so the prefilled message can carry
 * the reference. It returns `{ ref: null }` for everyone without a referral
 * cookie, which is almost everyone.
 *
 * WHY A FETCH RATHER THAN READING THE COOKIE DIRECTLY: the components can and
 * do read the readable `altivance_enq` cookie first — see
 * `useEnquiryRef()` — and only fall back to this endpoint. The endpoint exists
 * for the case where the readable cookie was cleared but the signed one
 * survived, and it is authoritative because it resolves the signed cookie
 * server-side.
 */
export async function GET() {
  try {
    const attribution = await currentAttribution();

    return NextResponse.json(
      { ref: attribution?.enquiryRef ?? null },
      {
        headers: {
          // Per-visitor and short-lived. `private` keeps it out of any shared
          // cache; a CDN caching this would hand one visitor's reference to
          // the next.
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch {
    return NextResponse.json({ ref: null }, { headers: { "Cache-Control": "no-store" } });
  }
}

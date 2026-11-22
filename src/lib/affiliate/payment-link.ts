import "server-only";

import {
  attributionByEmail,
  currentAttribution,
  isSelfReferral,
  recordEnquiry,
} from "./attribution";

/**
 * Deciding which affiliate, if any, a payment belongs to.
 * ----------------------------------------------------------------------------
 * This is the one place that answers that question for the online checkout,
 * and it is a separate module from `attribution.ts` so that
 * `/api/payments/initialize` imports a single function with a single job
 * rather than four primitives it has to sequence correctly.
 *
 * TWO SIGNALS, IN PRIORITY ORDER
 *
 *   1. The HTTP-only referral cookie on this request. Strongest: it is signed,
 *      it cannot be set by the client, and it is tied to a specific click.
 *
 *   2. The payer's email address matching an attribution that already recorded
 *      that address. Weaker, and deliberately narrow: it only re-finds a link
 *      that a contact form, a booking or an admin already established, so it
 *      cannot invent one. This is what covers the real and common case of
 *      someone clicking a referral link on their phone, talking to us on
 *      WhatsApp, and paying a fortnight later from a laptop.
 *
 * NEVER A SIGNAL: anything in the request body. A payer cannot nominate an
 * affiliate, because a field that credits a commission is a field worth
 * forging.
 *
 * SELF-REFERRAL is rejected at this point rather than at commission time, so
 * the payment row records honestly that it was not attributed, instead of
 * carrying an attribution that is later silently skipped.
 */

export type PaymentAttribution = {
  affiliateId: string;
  attributionId: string;
  /** "cookie" | "email" — which signal established the link. */
  source: "cookie" | "email";
  enquiryRef: string;
};

export async function resolvePaymentAttribution(payer: {
  email: string;
  phone: string | null;
}): Promise<PaymentAttribution | null> {
  try {
    /* ---- 1. The cookie ---------------------------------------------------- */

    const fromCookie = await currentAttribution();

    if (fromCookie) {
      if (isSelfReferral(fromCookie, payer)) {
        console.warn(
          `[affiliate] self-referral blocked: affiliate ${fromCookie.affiliateId} is paying through their own link`,
        );
        return null;
      }

      // Record the payer's identity against the attribution. This is what
      // makes the email fallback work for their NEXT instalment, which may be
      // weeks later from another device with no cookie.
      await recordEnquiry({
        attributionId: fromCookie.id,
        channel: "payment",
        email: payer.email,
        phone: payer.phone,
      });

      return {
        affiliateId: fromCookie.affiliateId,
        attributionId: fromCookie.id,
        source: "cookie",
        enquiryRef: fromCookie.enquiryRef,
      };
    }

    /* ---- 2. The email fallback -------------------------------------------- */

    const fromEmail = await attributionByEmail(payer.email);

    if (fromEmail) {
      if (isSelfReferral(fromEmail, payer)) return null;

      return {
        affiliateId: fromEmail.affiliateId,
        attributionId: fromEmail.id,
        source: "email",
        enquiryRef: fromEmail.enquiryRef,
      };
    }

    return null;
  } catch (error) {
    /**
     * Swallowed on purpose, and this is the important line in the file.
     *
     * This function runs inside the checkout path. If the affiliate tables are
     * missing, the database is briefly unreachable, or anything else here
     * throws, the customer must still be able to pay. An uncredited commission
     * is a bookkeeping problem an admin can fix by hand from the payment
     * reference; a 500 on the checkout button is a lost sale that nobody finds
     * out about.
     */
    console.error("[affiliate] could not resolve payment attribution:", error);
    return null;
  }
}

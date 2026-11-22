"use client";

import { useSyncExternalStore } from "react";

import { ENQUIRY_COOKIE } from "./constants";

/**
 * The current visitor's enquiry reference, for prefilled WhatsApp messages.
 * ----------------------------------------------------------------------------
 * COST FOR AN ORDINARY VISITOR: one `document.cookie` read, once, after mount.
 * No network request, no state update, no re-render. That is the whole point —
 * this hook is called by the floating WhatsApp button, which is on every page
 * of the site, so it had to be close to free for the ~100% of visitors who
 * arrived without a referral link.
 *
 * WHY A COOKIE READ AND NOT A FETCH
 *
 * The signed attribution token is HTTP-only and unreadable by design. So the
 * referral endpoint sets a SECOND cookie containing only the enquiry
 * reference, which JavaScript may read (see the note on `ENQUIRY_COOKIE` in
 * constants.ts). A reference on its own proves nothing — the server always
 * resolves it against its own records — so exposing it to the page costs
 * nothing and saves a request on every page load.
 *
 * WHY `useSyncExternalStore` AND NOT AN EFFECT
 *
 * A cookie is external state that React does not own, which is exactly what
 * this hook is for. The two obvious alternatives are both wrong:
 *
 *   - A `useState` initialiser reading `document` throws while
 *     server-rendering, and reading it during the first client render produces
 *     markup that differs from the server's — a hydration mismatch.
 *   - An effect that calls `setState` renders the whole component twice on
 *     every page load, which for a widget mounted site-wide is a real cost. It
 *     is also what `react-hooks/set-state-in-effect` exists to prevent.
 *
 * `useSyncExternalStore` solves both: `getServerSnapshot` supplies the value
 * React uses on the server and during hydration, so the two agree, and the
 * client snapshot is read synchronously with no extra render.
 *
 * `subscribe` is a no-op because this value cannot change during the life of
 * the page — the cookie is set by a redirect before the document loads, and
 * nothing in the client ever rewrites it. A real subscription would be
 * machinery with nothing to listen to.
 */

/** Nothing to subscribe to; see the note above. */
function subscribe(): () => void {
  return () => {};
}

function getSnapshot(): string | null {
  try {
    const match = document.cookie.match(
      new RegExp(`(?:^|;\\s*)${ENQUIRY_COOKIE}=([^;]*)`),
    );

    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    // A cookie read throws where site data is blocked. A missing reference
    // degrades the WhatsApp message to its normal text, which is what an
    // unreferred visitor gets anyway.
    return null;
  }
}

/**
 * On the server there is no cookie jar reachable from a client component, so
 * the snapshot is null and the first paint carries the unreferred message.
 * The client snapshot replaces it during hydration, before any interaction.
 */
function getServerSnapshot(): string | null {
  return null;
}

export function useEnquiryRef(): string | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * Appends the enquiry reference to a WhatsApp message, and tells the server
 * the button was used.
 *
 * Returns the `href` to use and an `onClick` to attach. Call it with the
 * message you would have sent anyway; for a visitor with no referral it hands
 * back that exact message and a no-op handler.
 */
export function whatsAppReferralLink(
  baseUrl: string,
  message: string,
  enquiryRef: string | null,
): string {
  const text = enquiryRef
    ? // Put the reference on its own line at the END. It must survive the
      // client editing the message before sending — which they routinely do —
      // and a trailing line is far less likely to be deleted than a prefix.
      `${message}\n\nRef: ${enquiryRef}`
    : message;

  // `baseUrl` may already carry a `?text=`; rebuild it so the reference is
  // never appended to an already-encoded parameter.
  const url = new URL(baseUrl);
  url.searchParams.set("text", text);

  return url.toString();
}

/**
 * Records that a referred visitor opened WhatsApp.
 *
 * `navigator.sendBeacon` where available: the browser is navigating away to
 * WhatsApp, and a `fetch` started on that click is routinely cancelled when
 * the page unloads — which is why naive click tracking undercounts. A beacon
 * is handed to the browser to deliver independently of the page's lifetime.
 *
 * Fires ONLY when there is a reference, so an ordinary visitor sends nothing.
 * Never awaited, never blocks the navigation, and every failure is swallowed:
 * opening WhatsApp is the thing the user asked for, and the tracking is ours.
 */
export function reportEnquiry(channel: "whatsapp" | "contact" | "booking", enquiryRef: string | null) {
  if (!enquiryRef) return;

  const body = JSON.stringify({ channel });

  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon(
        "/api/affiliate/enquiry",
        // A Blob with an explicit type, because `sendBeacon` sends a bare
        // string as `text/plain` and the route expects JSON.
        new Blob([body], { type: "application/json" }),
      );
      return;
    }

    // Older browsers: `keepalive` asks the fetch to outlive the page, which is
    // the same guarantee a beacon gives.
    void fetch("/api/affiliate/enquiry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Tracking must never interrupt the user's navigation.
  }
}

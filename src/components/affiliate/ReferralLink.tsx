"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Link2, Share2 } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The affiliate's referral link, with copy and native share.
 * ----------------------------------------------------------------------------
 * The single most-used control on the dashboard, so it gets the care:
 *
 *  - TWO link forms. The long `?ref=` form is what the brief publishes and
 *    what survives being pasted anywhere; the short `/r/CODE` form fits an
 *    Instagram bio and can be read out loud. Both attribute identically, so
 *    offering both costs nothing and the short one is genuinely faster (it
 *    skips the proxy redirect — see src/app/r/[code]/route.ts).
 *
 *  - `navigator.share` WHERE IT EXISTS, which on Android and iOS is the
 *    difference between "copy, switch app, paste" and one tap into WhatsApp.
 *    Feature-detected in an effect rather than during render, because reading
 *    `navigator` while server-rendering throws and reading it in a `useState`
 *    initialiser causes a hydration mismatch when the server and client
 *    disagree.
 *
 *  - A VISIBLE, ANNOUNCED confirmation. The copy succeeds silently otherwise,
 *    and a control that gives no feedback gets pressed repeatedly. The
 *    `role="status"` region is what makes that feedback reach a screen reader.
 */
export function ReferralLink({
  longLink,
  shortLink,
  code,
}: {
  longLink: string;
  shortLink: string;
  code: string;
}) {
  const [copied, setCopied] = useState<"long" | "short" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The timeout is cleared on unmount. Without this, navigating away inside
  // the two-second window leaves a setState pointing at a dead component.
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = useCallback(async (value: string, which: "long" | "short") => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      /**
       * `navigator.clipboard` is unavailable on an insecure origin, which
       * includes the `http://10.x.x.x` address used for phone testing. The
       * fallback is the deprecated `execCommand` path — deprecated, but it is
       * what works there, and silently failing to copy a referral link on the
       * device most affiliates use is not an acceptable outcome.
       */
      try {
        const scratch = document.createElement("textarea");
        scratch.value = value;
        scratch.setAttribute("readonly", "");
        scratch.style.position = "fixed";
        scratch.style.opacity = "0";
        document.body.appendChild(scratch);
        scratch.select();
        document.execCommand("copy");
        document.body.removeChild(scratch);
      } catch {
        return;
      }
    }

    setCopied(which);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(null), 2000);
  }, []);

  /**
   * Share where the browser supports it, copy where it does not.
   *
   * CAPABILITY IS CHECKED AT CLICK TIME, not during render.
   *
   * The obvious alternative — detect `navigator.share` in an effect and
   * conditionally render the button — sets state during mount, which
   * triggers a second render of the whole card on every load and is exactly
   * what the `react-hooks/set-state-in-effect` rule exists to prevent. It also
   * means the button pops in a frame after the rest of the card.
   *
   * Checking inside the handler needs no state, no effect and no second
   * render: the button is always there, and it does the best thing available
   * when pressed. On a desktop browser without the Web Share API that is a
   * copy, which is what the user wanted anyway.
   */
  const share = useCallback(async () => {
    const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

    if (!canShare) {
      await copy(shortLink, "short");
      return;
    }

    try {
      await navigator.share({
        title: "Altivance Academic Consultancy",
        text: "Academic support that actually helps — research guidance, data analysis, proofreading and study-abroad advice.",
        url: shortLink,
      });
    } catch {
      // An abort is the user closing the share sheet, which is not an error.
    }
  }, [shortLink, copy]);

  return (
    <div className="rounded-2xl border border-ink-200/60 bg-surface p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-brand-500" aria-hidden />
          <h2 className="font-display text-base font-bold text-ink-950">Your referral link</h2>
        </div>
        <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 font-mono text-xs font-semibold text-brand-500">
          {code}
        </span>
      </div>

      <LinkRow
        label="Full link"
        value={longLink}
        hint="Paste this anywhere — WhatsApp, X, a bio, an email signature."
        copied={copied === "long"}
        onCopy={() => copy(longLink, "long")}
      />

      <LinkRow
        label="Short link"
        value={shortLink}
        hint="Easier to say out loud or print. Tracks exactly the same."
        copied={copied === "short"}
        onCopy={() => copy(shortLink, "short")}
      />

      <button
        type="button"
        onClick={share}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-4 py-3 text-sm font-semibold text-on-brand shadow-layered-brand transition-transform active:scale-[0.98]"
      >
        <Share2 className="h-4 w-4" aria-hidden /> Share your link
      </button>

      {/*
        The announcement region. `aria-live="polite"` so the confirmation is
        read after whatever the user was already hearing, and it is always in
        the DOM — a live region added at the same moment its content changes is
        frequently not announced at all.
      */}
      <p role="status" aria-live="polite" className="sr-only">
        {copied ? "Link copied to the clipboard" : ""}
      </p>

      <p className="mt-4 text-xs leading-relaxed text-ink-500">
        Anyone who opens your link is attributed to you for 30 days, including
        if they come back later or contact us on WhatsApp.
      </p>
    </div>
  );
}

function LinkRow({
  label,
  value,
  hint,
  copied,
  onCopy,
}: {
  label: string;
  value: string;
  hint: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="mb-3 last:mb-0">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-[0.1em] text-ink-500">
          {label}
        </span>
      </div>

      <div className="flex gap-2">
        {/*
          A readonly input rather than a <p>. It makes the link selectable with
          a triple-click or a long-press, which is how people copy things when
          they do not notice the button, and it keeps the long URL on one line
          with its own scroll instead of wrapping the card.
        */}
        <input
          readOnly
          value={value}
          aria-label={`${label}: ${value}`}
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 rounded-xl border border-ink-200 bg-canvas px-3 py-2.5 font-mono text-xs text-ink-700 focus:border-brand-500/50 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
        />
        <button
          type="button"
          onClick={onCopy}
          className={cn(
            "flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors",
            copied
              ? "border-emerald-300 bg-emerald-50 text-emerald-800"
              : "border-ink-200 bg-canvas text-ink-700 hover:border-brand-500/40 hover:text-brand-500",
          )}
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5" aria-hidden /> Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden /> Copy
            </>
          )}
        </button>
      </div>

      <p className="mt-1.5 text-xs text-ink-500">{hint}</p>
    </div>
  );
}

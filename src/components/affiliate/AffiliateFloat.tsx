"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { BadgePercent, ArrowRight, X } from "lucide-react";

import { DEFAULT_COMMISSION_BPS, formatBps } from "@/lib/affiliate/constants";
import { duration, ease, spring } from "@/lib/motion";

/**
 * The affiliate programme's floating invitation.
 * ============================================================================
 * Most visitors never reach the footer, and the programme is a footer link. A
 * person who would happily earn a commission for recommending us therefore
 * never learns the programme exists. This is the one surface that tells them.
 *
 * WHY IT IS NOT SHOWN IMMEDIATELY
 *
 * A promotional widget that appears over an unread page is an interstitial,
 * and it is read as one. This waits for a signal that the visitor is actually
 * reading — a third of the way down, or thirty seconds — so the invitation
 * lands on someone who already likes what they are looking at. That is also
 * what keeps it out of the way of `WhatsAppFloat`, which arrives at three
 * seconds for people who want help right now.
 *
 * WHY IT SITS BOTTOM-LEFT
 *
 * `WhatsAppFloat` owns bottom-right at `z-50`, including a 288px panel that
 * opens upward. Two widgets in one corner is how a phone screen becomes
 * unusable. This takes the opposite corner and a lower layer, so even a
 * mis-measured viewport cannot let it cover the chat panel.
 *
 * WHY THE RATE IS A CONSTANT AND NOT A SETTING
 *
 * This renders from the root layout, and the root layout is statically
 * generated. Reading `affiliate_settings` here would make every page in the
 * site dynamic — a whole-site rendering regression paid for one number in a
 * teaser. `DEFAULT_COMMISSION_BPS` is the published default and the value the
 * settings table itself falls back to, so the two agree unless an admin
 * changes the programme-wide rate, in which case `/affiliate-program` — one
 * tap away, and reading live settings — shows the new figure.
 */

/** Scroll depth, as a fraction of the scrollable height, before it appears. */
const SCROLL_TRIGGER = 0.3;

/** Fallback for a short page that cannot be scrolled a third of the way. */
const DWELL_MS = 30_000;

/**
 * Dismissal is remembered for this long, not forever.
 *
 * "Not now" is rarely "never". A month is long enough that a returning
 * visitor is not nagged, and short enough that someone who declined while
 * skim-reading in March is asked again before they forget we have a
 * programme at all.
 */
const DISMISS_KEY = "altivance:affiliate-float:dismissed-at";
const DISMISS_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Where it would be noise rather than news.
 *
 * Inside the programme, the dashboard and the admin area the visitor has
 * already found it — an invitation to discover something they are currently
 * using reads as a widget that is not paying attention.
 */
const HIDDEN_ON = ["/affiliate", "/affiliate-program", "/admin"];

export function AffiliateFloat() {
  const pathname = usePathname();
  const prefersReduced = useReducedMotion() ?? false;

  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const suppressed = HIDDEN_ON.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  /* ---- Appear once the visitor is actually reading ---------------------- */
  useEffect(() => {
    if (suppressed || dismissed || visible) return;

    /**
     * The stored dismissal is read HERE rather than in an effect of its own
     * that calls `setDismissed`.
     *
     * Reading an external store and immediately setting state on mount is a
     * cascading render, and React's lint rule is right to reject it. Checking
     * it at the top of the effect that decides visibility is both cheaper and
     * clearer: a recently dismissed invitation installs no timer and no scroll
     * listener at all, rather than installing them and then undoing itself.
     *
     * Wrapped, because `localStorage` throws rather than returning null in a
     * private window with site data blocked. A storage failure must leave the
     * invitation showing — the fallback for "cannot remember" is the default
     * behaviour, not a blank corner.
     */
    try {
      const raw = window.localStorage.getItem(DISMISS_KEY);
      if (raw && Date.now() - Number(raw) < DISMISS_MS) return;
    } catch {
      /* no stored preference is readable; show it */
    }

    const timer = window.setTimeout(() => setVisible(true), DWELL_MS);

    const onScroll = () => {
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;

      // A page shorter than the viewport has nothing to scroll; the dwell
      // timer is the only trigger there, and dividing by zero would otherwise
      // make this fire instantly on every short page.
      if (scrollable <= 0) return;

      if (window.scrollY / scrollable >= SCROLL_TRIGGER) setVisible(true);
    };

    // `passive`, because this runs on every scroll frame and must never be
    // able to block one. See the same choice across the motion system.
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
    };
  }, [suppressed, dismissed, visible]);

  const dismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* dismissal still holds for this page view */
    }
  };

  if (suppressed) return null;

  const rate = formatBps(DEFAULT_COMMISSION_BPS);

  return (
    <AnimatePresence>
      {visible && !dismissed && (
        <motion.div
          className="fixed bottom-6 left-4 z-40 sm:left-6"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          initial={{ opacity: 0, x: prefersReduced ? 0 : -24, scale: prefersReduced ? 1 : 0.92 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{
            opacity: 0,
            x: prefersReduced ? 0 : -16,
            scale: prefersReduced ? 1 : 0.95,
            transition: { duration: duration.fast, ease: ease.exit },
          }}
          transition={prefersReduced ? { duration: 0 } : spring.gentle}
        >
          {/*
            The dismiss control is a SIBLING of the link, not a child.
            A <button> inside an <a> is invalid HTML and gives a keyboard user
            one target that does two different things depending on where the
            pointer happens to be.
          */}
          <div className="group relative">
            <motion.div
              whileHover={prefersReduced ? undefined : { y: -3 }}
              whileTap={prefersReduced ? undefined : { scale: 0.97 }}
              transition={spring.snappy}
            >
              <Link
                href="/affiliate-program"
                className="relative flex items-center gap-3 overflow-hidden rounded-full bg-gradient-to-r from-brand-400 to-brand-500 py-3 pl-3 pr-4 shadow-[0_10px_34px_-8px_rgba(99,3,3,0.65)] ring-1 ring-on-brand/15 transition-shadow duration-300 hover:shadow-[0_16px_44px_-10px_rgba(99,3,3,0.75)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas sm:py-3.5 sm:pl-4 sm:pr-5"
              >
                {/*
                  A sheen that sweeps once on arrival and again on hover.
                  Decorative, so it is dropped entirely under reduced motion
                  rather than slowed down — there is nothing here to explain.

                  The one deliberate `white` left in this component. It is a
                  specular highlight, not foreground, so it has to brighten
                  whatever it crosses — `on-brand` would turn it into a shadow
                  sweeping across the yellow pill in dark mode.
                */}
                {!prefersReduced && (
                  <motion.span
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 -left-full w-1/2 skew-x-[-20deg] bg-white/20 blur-md group-hover:animate-none"
                    initial={{ x: 0 }}
                    animate={{ x: ["0%", "400%"] }}
                    transition={{ duration: 1.4, delay: 0.45, ease: ease.silk }}
                  />
                )}

                <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-on-brand/15 sm:h-10 sm:w-10">
                  <BadgePercent className="h-[18px] w-[18px] text-on-brand sm:h-5 sm:w-5" aria-hidden />
                </span>

                <span className="relative flex flex-col text-left leading-none">
                  <span className="font-display text-[15px] font-black tracking-tight text-on-brand sm:text-base">
                    Earn {rate} per referral
                  </span>
                  {/*
                    The second line is the part that converts: the first line
                    says what you get, this says how little it costs you.
                    Hidden below 360px, where a two-line pill would crowd out
                    the page it is sitting on.
                  */}
                  <span className="mt-1 hidden text-[11px] font-medium text-on-brand/75 min-[360px]:block sm:text-xs">
                    Join the affiliate programme — free
                  </span>
                </span>

                <ArrowRight
                  className="relative hidden h-4 w-4 shrink-0 text-on-brand/70 transition-transform duration-300 group-hover:translate-x-0.5 sm:block"
                  aria-hidden
                />
              </Link>
            </motion.div>

            {/*
              Always rendered, not revealed on hover.
              A dismiss control that only exists on hover does not exist on a
              touchscreen, which is where an undismissable floating promotion
              is most unwelcome.
            */}
            <button
              type="button"
              onClick={dismiss}
              aria-label="Hide the affiliate programme invitation"
              className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full border border-ink-200/70 bg-surface text-ink-500 shadow-sm transition-colors duration-200 hover:bg-canvas hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

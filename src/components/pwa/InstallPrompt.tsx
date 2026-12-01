"use client";

/**
 * InstallPrompt
 * =============
 * The custom "Install Altivance" card.
 *
 * COLOUR — RED IN LIGHT MODE, YELLOW IN DARK MODE
 * ----------------------------------------------------------------------------
 * There is no theme detection anywhere in this file, and that is deliberate.
 * The design system already carries exactly this behaviour in a token:
 * `accent-*` resolves to the brand red (#630303) in light mode and to the
 * brand yellow (#fcc623) under `.dark` — see the `@theme` and `.dark` blocks in
 * globals.css, where the whole point of `accent-*` as distinct from `ruby-*`
 * and `gold-*` is "the one that turns yellow after dark".
 *
 * So the card is built from `accent-*` and `on-brand`, and it flips with the
 * rest of the site, instantly, including when the reader toggles the theme
 * while the card is open. Reading `document.documentElement.classList` and
 * branching on it would reimplement that in JavaScript, get it wrong on first
 * paint, and need maintaining in parallel with the stylesheet forever.
 *
 * `on-brand` matters as much as the accent itself: red needs white type on
 * top, yellow needs near-black. Hard-coding `text-white` here would leave the
 * primary button unreadable in dark mode — white on #fcc623 is 1.7:1.
 *
 * WHEN IT APPEARS
 * ----------------------------------------------------------------------------
 * Not on arrival. An install prompt shown to someone who has seen one page for
 * four seconds is asking them to commit to an app they have not evaluated, and
 * it is the single most-complained-about pattern on the mobile web. This waits
 * for a signal of actual interest — time on site, or a second page — and then
 * asks once. Dismissal is remembered for weeks, not for the session.
 *
 * `beforeinstallprompt` is captured and deferred, which is what lets the ask
 * be ours (branded, in context, at a sensible moment) rather than the
 * browser's grey infobar.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Download, Share, SquarePlus, WifiOff, X, Zap } from "lucide-react";
import { duration, ease, spring } from "@/lib/motion";

/** Minimal shape of the non-standard Chromium event. */
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISSED_KEY = "altivance:pwa-dismissed-at";
const INSTALLED_KEY = "altivance:pwa-installed";
const VISITS_KEY = "altivance:visits";

/** How long a dismissal is honoured. */
const SNOOZE_DAYS = 30;

/** Time on the page before a first-time visitor is asked, in ms. */
const DWELL_MS = 25_000;

/** Pages seen (across visits) after which the dwell wait is skipped. */
const ENGAGED_VISITS = 3;

/** Routes where the card must never appear. */
const SUPPRESSED = [/^\/admin(\/|$)/, /^\/affiliate(\/|$)/, /^\/pay(\/|$)/, /^\/book(\/|$)/];

function readNumber(key: string): number {
  try {
    return Number(window.localStorage.getItem(key)) || 0;
  } catch {
    // Private browsing, or storage disabled. Treating it as "never dismissed"
    // is the right failure mode: the card may reappear, but the reader can
    // always close it, whereas throwing here would take the page down.
    return 0;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* see readNumber */
  }
}

/** Already running as an installed app, in any of the ways that can be true. */
function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: window-controls-overlay)").matches ||
    // iOS Safari's own non-standard flag, which is the only signal there.
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  const iOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  // Chrome and Firefox on iOS are WebKit wrappers that cannot install to the
  // home screen at all, so showing them Safari's instructions would be wrong.
  const safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return iOS && safari;
}

export function InstallPrompt() {
  const prefersReduced = useReducedMotion() ?? false;

  const [visible, setVisible] = useState(false);
  /** iOS cannot be prompted programmatically — it gets instructions instead. */
  const [iosMode, setIosMode] = useState(false);
  const [installing, setInstalling] = useState(false);

  const deferred = useRef<BeforeInstallPromptEvent | null>(null);
  const dismissedThisLoad = useRef(false);
  /**
   * Whether this is iOS Safari, decided during detection but not published to
   * React state until the card is actually revealed.
   *
   * Setting it straight from the effect body would be a `setState` in an
   * effect — a committed render discarded immediately by a second one, which
   * React's lint rules flag. Nothing renders differently until `visible`
   * turns true anyway, so the flag can ride along with that one state change
   * in the timer callback and cost no extra render at all.
   */
  const iosDetected = useRef(false);

  const snoozed = useCallback(() => {
    const at = readNumber(DISMISSED_KEY);
    return at > 0 && Date.now() - at < SNOOZE_DAYS * 86_400_000;
  }, []);

  const hide = useCallback((remember: boolean) => {
    dismissedThisLoad.current = true;
    setVisible(false);
    if (remember) write(DISMISSED_KEY, String(Date.now()));
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Already installed, previously installed, or recently told no.
    if (isStandalone() || readNumber(INSTALLED_KEY) === 1 || snoozed()) return;

    if (SUPPRESSED.some((pattern) => pattern.test(window.location.pathname))) return;

    /* Engagement counter. Counted per page load rather than per session so a
       reader who opens three articles over three days is recognised as
       interested, which a sessionStorage counter would miss entirely. */
    const visits = readNumber(VISITS_KEY) + 1;
    write(VISITS_KEY, String(visits));

    let dwellTimer: ReturnType<typeof setTimeout> | null = null;

    const reveal = () => {
      if (dismissedThisLoad.current) return;
      setIosMode(iosDetected.current);
      setVisible(true);
    };

    const schedule = () => {
      if (visits >= ENGAGED_VISITS) {
        // Still a short beat, so the card animates in after the page has
        // settled rather than arriving on top of the first paint.
        dwellTimer = setTimeout(reveal, 2_500);
      } else {
        dwellTimer = setTimeout(reveal, DWELL_MS);
      }
    };

    function onBeforeInstallPrompt(event: Event) {
      // Suppress Chromium's own mini-infobar so the branded card below is the
      // only ask the reader sees. Without this they get two.
      event.preventDefault();
      deferred.current = event as BeforeInstallPromptEvent;
      schedule();
    }

    function onInstalled() {
      write(INSTALLED_KEY, "1");
      deferred.current = null;
      setVisible(false);
    }

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);

    /* iOS never fires `beforeinstallprompt` — Safari has no programmatic
       install at all — so the only way to offer it there is to explain the
       Share-sheet route. Gated to Safari on iOS specifically; see above. */
    if (isIosSafari()) {
      iosDetected.current = true;
      schedule();
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      if (dwellTimer) clearTimeout(dwellTimer);
    };
  }, [snoozed]);

  /* Escape closes it, as it would any transient overlay. Snoozed, not just
     hidden: pressing Escape is a deliberate "no". */
  useEffect(() => {
    if (!visible) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, hide]);

  async function install() {
    const event = deferred.current;
    if (!event) return;

    setInstalling(true);
    try {
      await event.prompt();
      const { outcome } = await event.userChoice;

      if (outcome === "accepted") write(INSTALLED_KEY, "1");
      // A declined native prompt is a real "no" and is snoozed like any other.
      else write(DISMISSED_KEY, String(Date.now()));
    } catch {
      // The event can only be used once; if it throws, drop it rather than
      // leaving a button that silently does nothing.
    } finally {
      deferred.current = null;
      setInstalling(false);
      setVisible(false);
    }
  }

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="dialog"
          aria-modal="false"
          aria-labelledby="pwa-install-title"
          aria-describedby="pwa-install-body"
          initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.97 }}
          animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }}
          transition={prefersReduced ? { duration: duration.fast } : spring.smooth}
          /*
            POSITION — clears both existing floats rather than covering them.
            `WhatsAppFloat` owns bottom-right at z-50 and `AffiliateFloat`
            bottom-left at z-40, both at `bottom-6` with a 56px target. On a
            phone this card sits at `bottom-28` (112px), above both, so the
            WhatsApp button — a primary conversion path — is never obscured by
            a promo. From `sm` up it centres, where the two corner floats are
            nowhere near it. z-[55] puts it over the affiliate float but under
            the mobile navigation drawer.
          */
          className="fixed inset-x-4 bottom-28 z-[55] sm:left-1/2 sm:right-auto sm:bottom-6 sm:w-[26rem] sm:-translate-x-1/2"
        >
          <div
            className={[
              "relative overflow-hidden rounded-3xl border border-accent-500/25",
              "bg-canvas/95 shadow-layered backdrop-blur-xl",
              // The accent hairline along the top edge is the clearest place
              // to state the theme: solid red on white, solid yellow on near
              // black, with no text contrast to compromise.
              "before:absolute before:inset-x-0 before:top-0 before:h-1 before:bg-gradient-to-r",
              "before:from-accent-400 before:via-accent-500 before:to-accent-400 before:content-['']",
            ].join(" ")}
          >
            {/* Accent bloom. Low-opacity so it tints the card rather than
                colouring it — a fully accent-filled card would be red enough
                to read as an error state in light mode. */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-accent-500/15 blur-3xl"
            />

            <button
              type="button"
              onClick={() => hide(true)}
              aria-label="Dismiss install prompt"
              className="absolute right-3 top-4 z-10 grid h-8 w-8 place-items-center rounded-full text-ink-500 transition-colors duration-200 ease-standard hover:bg-ink-100 hover:text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="relative p-5 pt-6 sm:p-6 sm:pt-7">
              <div className="flex items-start gap-4">
                {/* The real app icon, so what the reader is shown is what will
                    land on their home screen. */}
                <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-2xl border border-ink-200/70 bg-white shadow-sm">
                  <Image
                    src="/icons/icon-192.png"
                    alt=""
                    width={40}
                    height={40}
                    className="h-10 w-10 object-contain"
                  />
                </span>

                <div className="min-w-0 flex-1 pr-6">
                  <h2
                    id="pwa-install-title"
                    className="font-display text-base font-black leading-tight text-ink-950"
                  >
                    {iosMode ? "Add Altivance to your Home Screen" : "Install Altivance"}
                  </h2>
                  <p id="pwa-install-body" className="mt-1 text-sm leading-relaxed text-ink-600">
                    {iosMode
                      ? "Two taps, and it opens like an app — full screen, no address bar."
                      : "Get the full-screen app on your device. No store, no download wait."}
                  </p>
                </div>
              </div>

              {/* Two concrete reasons, not a feature list. Both are true of
                  this build: the service worker caches visited pages, and the
                  installed app opens without browser chrome. */}
              <ul className="mt-4 grid grid-cols-2 gap-2 text-[11px] font-medium text-ink-600">
                <li className="flex items-center gap-1.5 rounded-xl bg-surface px-3 py-2">
                  <WifiOff className="h-3.5 w-3.5 shrink-0 text-accent-500" aria-hidden="true" />
                  Reads offline
                </li>
                <li className="flex items-center gap-1.5 rounded-xl bg-surface px-3 py-2">
                  <Zap className="h-3.5 w-3.5 shrink-0 text-accent-500" aria-hidden="true" />
                  Opens instantly
                </li>
              </ul>

              {iosMode ? (
                <ol className="mt-4 space-y-2 rounded-2xl border border-accent-500/20 bg-accent-50 p-4 text-sm text-ink-700">
                  <li className="flex items-center gap-2.5">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent-500 text-[10px] font-bold text-on-brand">
                      1
                    </span>
                    Tap
                    <Share className="h-4 w-4 text-accent-500" aria-label="the Share button" />
                    in Safari&rsquo;s toolbar
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent-500 text-[10px] font-bold text-on-brand">
                      2
                    </span>
                    Choose
                    <SquarePlus className="h-4 w-4 text-accent-500" aria-hidden="true" />
                    <strong className="font-semibold text-ink-950">Add to Home Screen</strong>
                  </li>
                </ol>
              ) : null}

              <div className="mt-5 flex items-center gap-3">
                {!iosMode && (
                  <motion.button
                    type="button"
                    onClick={install}
                    disabled={installing}
                    whileHover={prefersReduced || installing ? undefined : { scale: 1.02, y: -1 }}
                    whileTap={prefersReduced || installing ? undefined : { scale: 0.98 }}
                    transition={{ duration: duration.fast, ease: ease.standard }}
                    /* `bg-accent-500` + `text-on-brand` is the whole brief:
                       red with white type in light mode, yellow with near-
                       black type in dark mode, from one pair of tokens. */
                    className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent-500 px-5 py-3 text-sm font-bold text-on-brand shadow-layered-brand transition-colors duration-200 ease-standard hover:bg-accent-400 disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    {installing ? "Opening…" : "Install app"}
                  </motion.button>
                )}

                <button
                  type="button"
                  onClick={() => hide(true)}
                  className={`rounded-xl px-4 py-3 text-sm font-semibold text-ink-600 transition-colors duration-200 ease-standard hover:bg-ink-100 hover:text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                    iosMode ? "flex-1 border border-ink-200" : ""
                  }`}
                >
                  {iosMode ? "Got it" : "Not now"}
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

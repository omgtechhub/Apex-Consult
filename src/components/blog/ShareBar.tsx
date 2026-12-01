"use client";

/**
 * ShareBar
 * --------
 * Share an article, with the Web Share API where it exists and named networks
 * where it does not.
 *
 * WHY THE URL IS BUILT ON THE CLIENT
 * The obvious implementation passes an absolute URL down from the server using
 * `SITE_URL`. That value is build-time inlined, so a link shared from a Vercel
 * preview deployment would point at production — the page the reader is
 * looking at and the page they send someone else would be different documents.
 * `window.location.href` is always the page actually being read.
 *
 * It does mean the links cannot be rendered during SSR, which is why the whole
 * row is gated on `mounted`. A share control is not content; a reader who
 * never hydrates loses nothing they can see, and the alternative is a row of
 * buttons that silently share the wrong address.
 *
 * NO FACEBOOK SDK, NO TWITTER WIDGET, NO ADDTHIS. Every one of those is a
 * third-party script that tracks the reader on an article page. These are
 * plain links to each network's share endpoint — no script, no cookie, no
 * measurable weight.
 */

import { useEffect, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Link2, Share2 } from "lucide-react";
import { duration, ease } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Props = {
  title: string;
  /** Used as the WhatsApp/X message body; falls back to the title. */
  summary?: string;
  layout?: "row" | "column";
  className?: string;
};

/** Inline marks, so the component pulls in no icon pack for three glyphs. */
function XIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" className={className}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function LinkedInIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" className={className}>
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 1 1 0-4.124 2.062 2.062 0 0 1 0 4.124zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.225 0z" />
    </svg>
  );
}

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" className={className}>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0 0 20.465 3.49" />
    </svg>
  );
}

/**
 * Read browser-only facts through `useSyncExternalStore` rather than through
 * an effect that calls `setState` on mount.
 *
 * Same pattern as `ThemeToggle`, and for the same reason: the effect version
 * renders once with a placeholder, commits it, then immediately re-renders
 * with the real value — a cascading render that React's lint rules flag. A
 * `getServerSnapshot` of `null`/`false` makes the server and the hydrating
 * client agree on "not known yet", and the real value arrives without a
 * second commit of wrong output.
 *
 * `popstate` is subscribed because `BlogIndex` rewrites the address bar with
 * `history.replaceState`; a share button that kept the URL from page load
 * would hand someone a link to the unfiltered index.
 */
function subscribeToLocation(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

const noopSubscribe = () => () => {};

export function ShareBar({ title, summary, layout = "row", className }: Props) {
  const prefersReduced = useReducedMotion() ?? false;

  const url = useSyncExternalStore(
    subscribeToLocation,
    () => window.location.href,
    () => ""
  );

  const canNativeShare = useSyncExternalStore(
    noopSubscribe,
    () => "share" in navigator,
    () => false
  );

  const [copied, setCopied] = useState(false);

  /* Reset the copied confirmation. Cleared through an effect rather than a
     bare setTimeout in the handler so an unmount mid-countdown cannot set
     state on a dead component. */
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!url) {
    // Reserve the row's height so the layout does not jump when it appears.
    return <div aria-hidden="true" className={cn("h-9", className)} />;
  }

  const encodedUrl = encodeURIComponent(url);
  const encodedTitle = encodeURIComponent(title);
  const message = encodeURIComponent(`${title}${summary ? ` — ${summary}` : ""}`);

  const targets = [
    {
      name: "X",
      href: `https://twitter.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}`,
      Icon: XIcon,
    },
    {
      name: "LinkedIn",
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
      Icon: LinkedInIcon,
    },
    {
      name: "WhatsApp",
      href: `https://wa.me/?text=${message}%20${encodedUrl}`,
      Icon: WhatsAppIcon,
    },
  ];

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Clipboard access is refused on insecure origins and in some embedded
      // browsers. Falling back to the native sheet is more useful than an
      // error the reader can do nothing about.
      if (canNativeShare) void navigator.share({ title, url }).catch(() => {});
    }
  }

  const buttonClass =
    "grid h-9 w-9 place-items-center rounded-full border border-ink-200 bg-surface text-ink-600 transition-colors duration-200 ease-standard hover:border-brand-500/40 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

  return (
    <div
      className={cn(
        "flex items-center gap-2",
        layout === "column" && "flex-col items-start",
        className
      )}
    >
      <span className="mr-1 text-[11px] font-bold uppercase tracking-[0.18em] text-ink-500">
        Share
      </span>

      <div className="flex items-center gap-2">
        {targets.map(({ name, href, Icon }) => (
          <a
            key={name}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Share this article on ${name}`}
            className={buttonClass}
          >
            <Icon className="h-[15px] w-[15px]" />
          </a>
        ))}

        <button type="button" onClick={copy} className={cn(buttonClass, "relative")}>
          {/* The icon swap IS the confirmation, so it must not be hidden from
              assistive tech — hence the live region alongside it. */}
          <AnimatePresence mode="wait" initial={false}>
            {copied ? (
              <motion.span
                key="done"
                initial={prefersReduced ? false : { scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={prefersReduced ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
                transition={{ duration: duration.fast, ease: ease.entrance }}
                className="text-brand-600"
              >
                <Check className="h-[15px] w-[15px]" aria-hidden="true" />
              </motion.span>
            ) : (
              <motion.span
                key="copy"
                initial={prefersReduced ? false : { scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={prefersReduced ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
                transition={{ duration: duration.fast, ease: ease.entrance }}
              >
                <Link2 className="h-[15px] w-[15px]" aria-hidden="true" />
              </motion.span>
            )}
          </AnimatePresence>
          <span className="sr-only">{copied ? "Link copied" : "Copy link to this article"}</span>
        </button>

        {/* The native sheet is the best option where it exists — it offers the
            reader's own apps — so it is offered first on touch devices and
            simply absent on desktop browsers that do not implement it. */}
        {canNativeShare && (
          <button
            type="button"
            onClick={() => void navigator.share({ title, text: summary, url }).catch(() => {})}
            aria-label="Share using your device"
            className={buttonClass}
          >
            <Share2 className="h-[15px] w-[15px]" aria-hidden="true" />
          </button>
        )}
      </div>

      <span aria-live="polite" className="sr-only">
        {copied ? "Link copied to clipboard" : ""}
      </span>
    </div>
  );
}

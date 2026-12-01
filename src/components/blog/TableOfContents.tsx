"use client";

/**
 * TableOfContents
 * ---------------
 * The sticky contents rail beside a long article: where you are, what is left,
 * and one click to anywhere.
 *
 * WHY THE PROGRESS RAIL IS HERE AND NOT AT THE TOP OF THE SCREEN
 * The layout already has a global `ScrollProgress` hairline fixed to the top
 * of the viewport. A second bar measuring almost the same thing would be
 * noise. So article progress is expressed as a fill down the contents rail,
 * where it means something different and more useful: not "how far down the
 * document" but "how far through the reading, and which section am I in".
 *
 * ONE SCROLL HANDLER, NOT TWO MECHANISMS
 * Active-section tracking could use IntersectionObserver and progress could
 * use Framer's `useScroll`. Both would then run independently, on different
 * schedules, and can disagree for a frame — the rail says you are 60% through
 * while the highlight still sits on the previous heading. A single
 * rAF-throttled handler computes both from one layout read, so they cannot
 * drift apart, and it is also the cheaper option: one `getBoundingClientRect`
 * pass per frame instead of an observer per heading.
 *
 * `position: sticky` is used rather than `fixed`. Lenis drives the page's
 * scroll and a fixed element has to be positioned by hand against it; sticky
 * is handled by the compositor and needs no JavaScript at all.
 */

import { useEffect, useRef, useState } from "react";
import type { Heading } from "@/lib/article";
import { cn } from "@/lib/utils";

/**
 * Distance below the viewport top at which a heading counts as "current".
 *
 * Matches the `scroll-mt-28` on article headings (7rem) plus a little, so the
 * section highlighted is the one a reader is actually looking at rather than
 * the one that has just left the top of the screen.
 */
const ACTIVE_OFFSET = 140;

export function TableOfContents({
  headings,
  /** Id of the element whose extent defines 100% read. */
  articleId = "article-body",
}: {
  headings: Heading[];
  articleId?: string;
}) {
  const [activeId, setActiveId] = useState<string>(headings[0]?.id ?? "");
  const [progress, setProgress] = useState(0);

  const frame = useRef<number | null>(null);

  useEffect(() => {
    if (!headings.length) return;

    const article = document.getElementById(articleId);

    function measure() {
      frame.current = null;

      /* Active section: the last heading whose top has passed the offset.
         Walking backwards and stopping at the first match is O(1) in the
         common case — a reader near the end of a long article. */
      let current = headings[0]?.id ?? "";
      for (let i = headings.length - 1; i >= 0; i--) {
        const el = document.getElementById(headings[i].id);
        if (el && el.getBoundingClientRect().top <= ACTIVE_OFFSET) {
          current = headings[i].id;
          break;
        }
      }
      setActiveId(current);

      /* Progress through the article element, not the document. The document
         includes the hero, the related strip and the footer; counting those
         would show "80% read" to someone who still has two sections left. */
      if (article) {
        const rect = article.getBoundingClientRect();
        // How far the viewport top has travelled into the article, over the
        // distance it can travel while any of the article is still above it.
        const travelled = -rect.top;
        const distance = rect.height - window.innerHeight;
        const ratio = distance > 0 ? travelled / distance : travelled > 0 ? 1 : 0;
        setProgress(Math.min(1, Math.max(0, ratio)));
      }
    }

    function onScroll() {
      // Coalesce to one measurement per frame. Lenis emits scroll far more
      // often than the display refreshes, and every handler here reads layout.
      if (frame.current === null) frame.current = requestAnimationFrame(measure);
    }

    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [headings, articleId]);

  if (headings.length < 2) return null;

  return (
    <nav aria-labelledby="toc-heading" className="relative">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2
          id="toc-heading"
          className="text-[11px] font-bold uppercase tracking-[0.18em] text-ink-500"
        >
          On this page
        </h2>
        <span
          className="text-[11px] font-semibold tabular-nums text-ink-400"
          /* Announced politely rather than silently: a percentage that updates
             on every scroll frame would be unusable if it were assertive. */
          aria-live="polite"
          aria-atomic="true"
        >
          {Math.round(progress * 100)}%
        </span>
      </div>

      <div className="relative">
        {/* The rail. Track and fill are siblings so the fill can be a pure
            transform — scaleY never triggers layout, which matters when it is
            written every frame. */}
        <div aria-hidden="true" className="absolute left-0 top-0 h-full w-px bg-ink-200" />
        <div
          aria-hidden="true"
          className="absolute left-0 top-0 h-full w-px origin-top bg-gradient-to-b from-brand-400 to-brand-500"
          style={{ transform: `scaleY(${progress})` }}
        />

        <ul className="space-y-0.5">
          {headings.map((heading) => {
            const active = heading.id === activeId;
            return (
              <li key={heading.id}>
                <a
                  href={`#${heading.id}`}
                  aria-current={active ? "location" : undefined}
                  className={cn(
                    "block border-l-2 py-1.5 text-[0.8125rem] leading-snug transition-colors duration-200 ease-standard",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
                    heading.level === 3 ? "pl-7 pr-2" : "pl-4 pr-2 font-medium",
                    active
                      ? "border-brand-500 text-brand-600"
                      : "border-transparent text-ink-500 hover:text-ink-950"
                  )}
                >
                  {heading.text}
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}

/**
 * The same outline, collapsed, for narrow screens where there is no sidebar.
 *
 * A `<details>` element rather than a JavaScript disclosure: it is open/close
 * state the browser already implements, it is keyboard- and screen-reader-
 * correct with no ARIA, and it works before hydration — which on a phone over
 * a slow connection is a real window, not a theoretical one.
 */
export function MobileContents({ headings }: { headings: Heading[] }) {
  if (headings.length < 2) return null;

  return (
    <details className="group mb-10 rounded-2xl border border-ink-200/70 bg-surface lg:hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-sm font-semibold text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [&::-webkit-details-marker]:hidden">
        <span>
          In this article
          <span className="ml-2 font-normal text-ink-500">({headings.length} sections)</span>
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-4 w-4 shrink-0 text-ink-500 transition-transform duration-300 ease-standard group-open:rotate-180"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>

      <ul className="border-t border-ink-200/70 px-5 py-3">
        {headings.map((heading) => (
          <li key={heading.id}>
            <a
              href={`#${heading.id}`}
              className={cn(
                "block py-1.5 text-sm leading-snug text-ink-600 transition-colors duration-200 ease-standard hover:text-brand-600",
                heading.level === 3 && "pl-4 text-[0.8125rem]"
              )}
            >
              {heading.text}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

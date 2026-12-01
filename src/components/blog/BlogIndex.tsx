"use client";

/**
 * BlogIndex
 * ---------
 * Search, category filtering, sorting and progressive disclosure for the blog
 * index. The page itself stays a server component — it owns the route metadata
 * and the data read — and hands this the already-loaded summaries.
 *
 * WHAT CHANGED AND WHY
 *
 * The previous `BlogExplorer` filtered by category and nothing else. With
 * eight posts that is adequate; with the archive this is built for it is not,
 * because the question a returning reader actually has is "where is the thing
 * about SPSS", not "show me everything in Data Analysis".
 *
 * Three deliberate decisions:
 *
 * 1. FILTER STATE LIVES IN THE URL. `?q=spss&category=Research` is shareable,
 *    survives a refresh, and makes the browser Back button undo a filter
 *    instead of leaving the site. It is written with `history.replaceState`
 *    rather than `router.replace` on purpose: the router variant re-runs the
 *    server component on every keystroke, which is a network round trip to
 *    filter an array that is already in memory.
 *
 * 2. THE LEAD CARD ONLY EXISTS IN THE DEFAULT VIEW. A big promoted card is a
 *    statement about what is most worth reading; once a reader has typed a
 *    query, the most relevant result belongs at the top at the same weight as
 *    everything else. Keeping it promoted while filtering actively misleads.
 *
 * 3. THE PILLS ARE TOGGLE BUTTONS, NOT TABS. They were `role="tab"` without
 *    the arrow-key navigation the pattern requires, which is worse than no
 *    ARIA at all — it promises a keyboard interaction that is not implemented.
 *    `aria-pressed` describes what these actually are.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Search, SlidersHorizontal, X } from "lucide-react";
import type { BlogSummary } from "@/content/blog/types";
import { duration, ease, spring, stagger, travel } from "@/lib/motion";
import { PostCard } from "./PostCard";

/** Cards revealed per "Show more" press, and in the initial view. */
const PAGE_SIZE = 9;

type Sort = "newest" | "oldest" | "quickest";

const SORTS: Array<{ value: Sort; label: string }> = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "quickest", label: "Quickest read" },
];

/**
 * Matching is done over title, excerpt, category and tags.
 *
 * Not over the article body: bodies are deliberately not sent to the client
 * (see `getPostSummaries`), and shipping 60KB of prose per post to power a
 * search box would cost more than the feature is worth. Title, excerpt and
 * tags are what readers search by in practice.
 */
function matches(post: BlogSummary, query: string): boolean {
  if (!query) return true;

  const haystack = [post.title, post.excerpt, post.category, ...post.tags]
    .join(" ")
    .toLowerCase();

  // Every whitespace-separated term must appear. "spss analysis" should narrow
  // the results, not widen them the way an OR match would.
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => haystack.includes(term));
}

export function BlogIndex({
  posts,
  categories,
  initialQuery = "",
  initialCategory = "All",
}: {
  posts: BlogSummary[];
  categories: string[];
  initialQuery?: string;
  initialCategory?: string;
}) {
  const prefersReduced = useReducedMotion() ?? false;

  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState(
    categories.includes(initialCategory) ? initialCategory : "All"
  );
  const [sort, setSort] = useState<Sort>("newest");
  const [visible, setVisible] = useState(PAGE_SIZE);

  const searchRef = useRef<HTMLInputElement>(null);

  /**
   * Every filter change resets pagination, and does so in the handler that
   * caused it rather than in an effect watching the result.
   *
   * Without the reset, narrowing from forty results to four while twenty-seven
   * are shown leaves "Show more" on screen with nothing behind it. The effect
   * version of this is the textbook cascading render — React commits a tree
   * built from the new filter and the old page size, then immediately throws
   * it away — and it is flagged by `react-hooks/set-state-in-effect` for
   * exactly that reason. Resetting at the source means there is never a frame
   * in which the two disagree.
   */
  const changeQuery = useCallback((value: string) => {
    setQuery(value);
    setVisible(PAGE_SIZE);
  }, []);

  const changeCategory = useCallback((value: string) => {
    setCategory(value);
    setVisible(PAGE_SIZE);
  }, []);

  const changeSort = useCallback((value: Sort) => {
    setSort(value);
    setVisible(PAGE_SIZE);
  }, []);

  const isFiltered = query.trim() !== "" || category !== "All" || sort !== "newest";

  /* Keep the address bar in step with the filters. `replaceState` rather than
     `pushState` so typing eight characters does not leave eight entries in the
     reader's history for the Back button to walk through. */
  useEffect(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (category !== "All") params.set("category", category);

    const search = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${search ? `?${search}` : ""}`
    );
  }, [query, category]);

  /* `/` focuses search — the convention on every documentation and archive
     site, and free to support. Ignored while the reader is already typing
     somewhere, so it cannot swallow a slash in another field. */
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }

      event.preventDefault();
      searchRef.current?.focus();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const results = useMemo(() => {
    const filtered = posts.filter(
      (p) => (category === "All" || p.category === category) && matches(p, query.trim())
    );

    const ordered = [...filtered];
    if (sort === "oldest") ordered.reverse();
    else if (sort === "quickest") ordered.sort((a, b) => a.readTime - b.readTime);

    return ordered;
  }, [posts, category, query, sort]);

  /** The promoted lead, in the unfiltered view only — see the header note. */
  const lead = !isFiltered ? (results.find((p) => p.featured) ?? results[0]) : undefined;
  const rest = lead ? results.filter((p) => p.slug !== lead.slug) : results;
  const shown = rest.slice(0, visible);
  const remaining = rest.length - shown.length;

  const clearAll = useCallback(() => {
    setQuery("");
    setCategory("All");
    setSort("newest");
    setVisible(PAGE_SIZE);
    searchRef.current?.focus();
  }, []);

  const cardMotion = {
    initial: prefersReduced ? { opacity: 0 } : { opacity: 0, y: travel.md, filter: "blur(6px)" },
    animate: prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0, filter: "blur(0px)" },
    exit: prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.97, filter: "blur(4px)" },
  };

  return (
    <>
      {/* ── Controls ──────────────────────────────────────────────────────── */}
      <div className="mb-10 flex flex-col gap-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400"
            />
            <label htmlFor="blog-search" className="sr-only">
              Search articles
            </label>
            <input
              id="blog-search"
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => changeQuery(e.target.value)}
              placeholder="Search articles, topics, tags…"
              /* The native search clear button is browser-dependent and
                 unstyleable; this ships its own below. */
              className="w-full rounded-full border border-ink-200 bg-surface py-3 pl-11 pr-11 text-sm text-ink-950 placeholder:text-ink-400 transition-[border-color,box-shadow] duration-200 ease-standard focus:border-brand-500/50 focus:outline-none focus:ring-2 focus:ring-brand-500/25 [&::-webkit-search-cancel-button]:appearance-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  changeQuery("");
                  searchRef.current?.focus();
                }}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-ink-500 transition-colors duration-200 ease-standard hover:bg-ink-100 hover:text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="relative shrink-0">
            <SlidersHorizontal
              aria-hidden="true"
              className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400"
            />
            <label htmlFor="blog-sort" className="sr-only">
              Sort articles
            </label>
            <select
              id="blog-sort"
              value={sort}
              onChange={(e) => changeSort(e.target.value as Sort)}
              className="w-full cursor-pointer appearance-none rounded-full border border-ink-200 bg-surface py-3 pl-11 pr-9 text-sm font-medium text-ink-800 transition-[border-color] duration-200 ease-standard focus:border-brand-500/50 focus:outline-none focus:ring-2 focus:ring-brand-500/25 sm:w-auto"
            >
              {SORTS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Category pills. The active background is one shared element
            (`layoutId`), so it slides between pills rather than blinking off
            and on — the eye tracks a single object and the state change is
            unambiguous. */}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by category">
          {categories.map((cat) => {
            const active = cat === category;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => changeCategory(cat)}
                className={`relative rounded-full px-4 py-2 text-sm font-medium transition-colors duration-200 ease-standard focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas active:scale-95 ${
                  active
                    ? "text-on-brand"
                    : "border border-ink-200 bg-surface text-ink-600 hover:border-brand-500/30 hover:text-ink-950"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="blog-category-pill"
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full bg-gradient-to-r from-brand-400 to-brand-500 shadow-md"
                    transition={prefersReduced ? { duration: 0 } : spring.snappy}
                  />
                )}
                <span className="relative z-10">{cat}</span>
              </button>
            );
          })}
        </div>

        {/* Result count. `aria-live` because the grid updates without any
            navigation, and a screen-reader user otherwise gets no feedback
            that typing changed anything. */}
        <div className="flex items-center justify-between gap-4 text-sm text-ink-500">
          <p aria-live="polite" aria-atomic="true">
            {results.length === 0
              ? "No matching articles"
              : `${results.length} article${results.length === 1 ? "" : "s"}`}
            {query.trim() && (
              <>
                {" "}
                for <span className="font-medium text-ink-800">“{query.trim()}”</span>
              </>
            )}
          </p>

          {isFiltered && (
            <button
              type="button"
              onClick={clearAll}
              className="shrink-0 font-medium text-brand-600 underline underline-offset-4 transition-colors duration-200 ease-standard hover:text-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* ── Lead ──────────────────────────────────────────────────────────── */}
      {lead && (
        <motion.div layout className="mb-8">
          <PostCard
            post={lead}
            variant="lead"
            priority
            sizes="(max-width: 1024px) 100vw, 1100px"
          />
        </motion.div>
      )}

      {/* ── Grid ──────────────────────────────────────────────────────────── */}
      <motion.div layout className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <AnimatePresence mode="popLayout" initial={false}>
          {shown.map((post, i) => (
            <motion.div
              key={post.slug}
              layout
              {...cardMotion}
              transition={{
                duration: prefersReduced ? duration.fast : duration.slow,
                /* Capped so the twelfth card is not still waiting half a
                   second after the first. */
                delay: prefersReduced ? 0 : Math.min(i, 6) * stagger.tight,
                ease: ease.entrance,
              }}
            >
              <PostCard post={post} />
            </motion.div>
          ))}
        </AnimatePresence>
      </motion.div>

      {/* ── Show more ─────────────────────────────────────────────────────── */}
      {remaining > 0 && (
        <div className="mt-12 flex justify-center">
          <motion.button
            type="button"
            onClick={() => setVisible((v) => v + PAGE_SIZE)}
            whileHover={prefersReduced ? undefined : { scale: 1.02, y: -1 }}
            whileTap={prefersReduced ? undefined : { scale: 0.98 }}
            className="rounded-full border border-ink-200 bg-surface px-7 py-3 text-sm font-semibold text-ink-950 transition-colors duration-200 ease-standard hover:border-brand-500/40 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
          >
            Show {Math.min(remaining, PAGE_SIZE)} more
            <span className="sr-only"> articles</span>
          </motion.button>
        </div>
      )}

      {/* ── Empty state ───────────────────────────────────────────────────── */}
      <AnimatePresence>
        {results.length === 0 && (
          <motion.div
            className="py-20 text-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: duration.base }}
          >
            <div
              aria-hidden="true"
              className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl border border-ink-200 bg-surface"
            >
              <Search className="h-5 w-5 text-ink-400" />
            </div>
            <p className="mb-1 font-display text-lg font-bold text-ink-950">
              Nothing matches that yet
            </p>
            <p className="mx-auto mb-6 max-w-sm text-sm leading-relaxed text-ink-600">
              Try a broader term, or clear the filters to see everything we have published.
            </p>
            <button
              type="button"
              onClick={clearAll}
              className="rounded-full bg-gradient-to-r from-brand-400 to-brand-500 px-6 py-2.5 text-sm font-semibold text-on-brand shadow-layered-brand transition-transform duration-200 ease-standard active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
            >
              Show all articles
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

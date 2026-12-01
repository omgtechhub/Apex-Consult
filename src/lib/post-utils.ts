/**
 * Slug and read-time helpers.
 *
 * Kept out of the page files so the new-post and edit-post actions cannot drift
 * apart in how they derive these values.
 */

/** URL-safe slug. Strips accents so "Café" and "Cafe" don't produce two URLs. */
export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 200);
}

/** ~200 wpm, the usual figure for online prose. Always at least 1. */
export function estimateReadTime(content: string): number {
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

/**
 * Render an ISO date-only string ("2026-11-18") for display.
 *
 * `timeZone: "UTC"` is load-bearing, not boilerplate. `new Date("2026-11-18")`
 * is parsed as UTC midnight, so formatting it in a timezone behind UTC yields
 * the seventeenth. The server renders in UTC on Vercel and the browser renders
 * in the reader's zone, so without this the date differs between the SSR HTML
 * and the hydrated output — a hydration mismatch that makes React discard the
 * server tree, on every article, for anyone west of Greenwich.
 */
export function formatPostDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

/** Compact form for dense card footers: "18 Nov 2026". */
export function formatPostDateShort(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

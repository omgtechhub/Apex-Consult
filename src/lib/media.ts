/**
 * Shared helper for the two media routes.
 *
 * WHY THIS EXISTS
 * The `media` table is created by a migration (`npm run media:migrate`), which
 * is a separate step from deploying the code that uses it. Between those two
 * moments every query against it fails with Postgres `42P01 undefined_table`,
 * and an unhandled one surfaces as a bare 500 — in the admin UI that reads as
 * "uploading is broken", with nothing anywhere saying why.
 *
 * Detecting that one error code lets the routes say the actual thing: the
 * library has not been set up yet, and here is the command that sets it up.
 */

/** Postgres `undefined_table`. The table has not been created yet. */
const UNDEFINED_TABLE = "42P01";

/**
 * WALKS THE `cause` CHAIN — this is not defensive padding.
 *
 * Drizzle does not rethrow the driver's error: it wraps it in a
 * `DrizzleQueryError` carrying the original as `cause`, so the `code` the
 * driver set is one level down. Checking only the top-level object therefore
 * never matched, and the first live request for an uploaded image returned a
 * bare 500 instead of the 404 this is here to produce. Caught by curling the
 * deployed route rather than by any type error.
 *
 * Bounded to a few links so a self-referential cause cannot spin.
 */
export function isMissingMediaTable(error: unknown): boolean {
  let current: unknown = error;

  for (let depth = 0; depth < 5 && current; depth++) {
    if (typeof current !== "object") return false;
    if ((current as { code?: unknown }).code === UNDEFINED_TABLE) return true;
    current = (current as { cause?: unknown }).cause;
  }

  return false;
}

export const MEDIA_SETUP_MESSAGE =
  "The media library table has not been created yet. Run `npm run media:migrate` against this database, then try again.";

/** The curated photographs in /public/images. Mirrors `imageBlur.ts`. */
const LIBRARY_KEYS = new Set([
  "student-focus",
  "graduates-joy",
  "peer-review",
  "graduates-group",
  "library-desks",
  "caps-sky",
  "reading-room",
  "study-group",
  "hero-library",
  "hero-library-soft",
]);

/**
 * Resolve a raw `cover_image` value for an ADMIN preview.
 *
 * Deliberately separate from `resolveCover` in `src/lib/blog.ts`, which is
 * `server-only` and always returns something renderable by falling back to a
 * default photograph. That fallback is right on the public site — a blog card
 * must never show a broken box — and wrong here, where "this post has no
 * cover" is exactly the fact the editor needs to see. So this returns null
 * instead of substituting.
 *
 * `unoptimized` is set for uploads: they are already compressed and sized, and
 * running every 64px admin thumbnail through the image optimizer would create
 * a cache entry per upload to save nothing.
 */
export function adminThumbnail(
  value: string | null
): { src: string; unoptimized: boolean } | null {
  if (!value) return null;

  const raw = value.trim();
  if (!raw) return null;
  if (raw.startsWith("/api/media/")) return { src: raw, unoptimized: true };

  const key = raw.replace(/^\/?images\//, "").replace(/\.(jpe?g|png|webp|avif)$/i, "");
  return LIBRARY_KEYS.has(key) ? { src: `/images/${key}.jpg`, unoptimized: false } : null;
}

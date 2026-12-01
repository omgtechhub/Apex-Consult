import "server-only";

import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { posts } from "@/db/schema";
import { AUTHORS } from "@/content/blog/authors";
import { BUNDLED } from "@/content/blog";
import {
  CATEGORIES,
  type BlogPost,
  type BlogSummary,
  type Cover,
  type CoverImage,
} from "@/content/blog/types";
import { blur } from "@/lib/imageBlur";
import { estimateReadTime } from "@/lib/post-utils";

/**
 * The blog's data layer.
 * ----------------------------------------------------------------------------
 * THE BUG THIS FIXES
 *
 * `/admin/posts` is a working CMS: it writes to the `posts` table, toggles
 * `published`, and calls `revalidatePath("/blog")` on every change. The public
 * blog never read that table. It rendered a hard-coded array in the page
 * module, and `/blog/[slug]` rendered the SAME sample article for every slug —
 * eight distinct URLs serving one body, each with a `generateMetadata` that
 * title-cased the slug and described an article nobody could read.
 *
 * So an editor could write a post, publish it, watch the admin list say
 * "published", and it would never appear anywhere. Nothing surfaced that; the
 * revalidate call even made it look wired up.
 *
 * HOW IT WORKS NOW
 *
 * Two sources, one shape. Published rows from the database are normalised into
 * `BlogPost` and merged with the bundled articles in `src/content/blog`. The
 * database wins on a slug collision, so an editor can supersede a bundled
 * article by publishing one with the same slug — without a deploy.
 *
 * WHY THE BUNDLED SET STAYS
 *
 * It is the floor. `/blog` renders during a database outage, during a cold
 * Neon wake, and at build time on a machine with no `DATABASE_URL`. Every read
 * below is wrapped: a failure logs and degrades to the bundled set rather than
 * throwing a 500 over a marketing page. Same reasoning as
 * `FALLBACK_SCHOLARSHIPS`.
 */

/** Matches the ISR window used across the site's content pages. */
export const BLOG_REVALIDATE_SEC = 300;

/**
 * Fallback cover for a post whose `cover_image` names nothing we can serve.
 *
 * `cover_image` is a free-text column, so it can hold a library key, an
 * uploaded `/api/media/<uuid>` path, a filename with an extension, or a typo.
 * `<Image>` given a path that 404s renders a broken box, so an unvalidated
 * value is a visible defect on the index rather than a cosmetic one.
 */
const DEFAULT_COVER: CoverImage = "library-desks";

/** A bundled photograph, resolved. */
function libraryCover(key: CoverImage): Cover {
  return { src: `/images/${key}.jpg`, blurDataURL: blur[key], key };
}

/** `/api/media/<uuid>`, the shape `POST /api/admin/media` returns. */
const MEDIA_PATH = /^\/api\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The byline used for CMS posts, which carry no author column. */
const DEFAULT_AUTHOR = AUTHORS.obi;

/**
 * Resolve an editor's `cover_image` into something renderable.
 *
 * Three accepted forms, in priority order:
 *
 *   `/api/media/<uuid>`     an upload. Served by `src/app/api/media/[id]`.
 *   a library key           "student-focus", "student-focus.jpg" and
 *                           "/images/student-focus.jpg" all resolve — all
 *                           three are things a person reasonably types, and
 *                           the first two are what the old `<select>` stored.
 *   anything else           the default, rather than a broken image.
 *
 * An upload's blur placeholder is NOT fetched here. Doing so would mean a
 * second query per post on the index — nine posts, nine round trips — to
 * render a placeholder that is visible for a few hundred milliseconds. The
 * upload path simply renders without `placeholder="blur"`; the aspect box in
 * `PostCard` already reserves the space, so nothing shifts either way.
 */
function resolveCover(value: string | null): Cover {
  if (!value) return libraryCover(DEFAULT_COVER);

  const raw = value.trim();
  if (MEDIA_PATH.test(raw)) return { src: raw };

  const key = raw.replace(/^\/?images\//, "").replace(/\.(jpe?g|png|webp|avif)$/i, "");

  return key in blur ? libraryCover(key as CoverImage) : libraryCover(DEFAULT_COVER);
}

/**
 * Map free-text category input onto the closed taxonomy.
 *
 * Case- and space-insensitive, because "study abroad" and "Study Abroad" are
 * the same category to a reader and two different filter pills to a `Set`.
 * Unrecognised values fall through to "Research" rather than creating a pill
 * that matches one post.
 */
function normaliseCategory(value: string | null): string {
  if (!value) return "Research";
  const needle = value.trim().toLowerCase();
  return CATEGORIES.find((c) => c.toLowerCase() === needle) ?? "Research";
}

/** `created_at` is nullable in the schema; a post with no date sorts last. */
function toIsoDate(value: Date | null): string {
  return (value ?? new Date(0)).toISOString().slice(0, 10);
}

type PostRow = typeof posts.$inferSelect;

function fromRow(row: PostRow): BlogPost {
  const content = row.content ?? "";

  return {
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt ?? "",
    category: normaliseCategory(row.category),
    tags: Array.isArray(row.tags) ? row.tags : [],
    cover: resolveCover(row.coverImage),
    author: DEFAULT_AUTHOR,
    date: toIsoDate(row.createdAt),
    // Only surfaced when it differs from the publish date; `updated_at` is
    // touched on every save, including the one that published the row.
    updated:
      row.updatedAt && row.createdAt && row.updatedAt.getTime() - row.createdAt.getTime() > 86_400_000
        ? toIsoDate(row.updatedAt)
        : undefined,
    // Trust the stored value only if it is a sane positive number; otherwise
    // compute it. An editor leaving the field blank should not produce
    // "0 min read".
    readTime: row.readTime && row.readTime > 0 ? row.readTime : estimateReadTime(content),
    featured: Boolean(row.featuredAt),
    content,
    source: "cms",
  };
}

/** Newest first, with a stable tiebreak so the order never flickers between renders. */
function byDateDesc(a: BlogPost, b: BlogPost): number {
  return b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug);
}

async function readPublishedRows(): Promise<BlogPost[]> {
  try {
    const rows = await db
      .select()
      .from(posts)
      .where(eq(posts.published, true))
      .orderBy(desc(posts.createdAt));

    // A row with no body would render an article page that is all chrome and
    // no article, so it is treated as not ready rather than as published.
    return rows.filter((r) => r.content?.trim()).map(fromRow);
  } catch (error) {
    // Degrade, do not throw. A database blip must not 500 the blog index.
    console.error("[blog] could not read posts from the database:", error);
    return [];
  }
}

/**
 * Every post the site can show, newest first.
 *
 * NOT memoised across requests, deliberately.
 *
 * `/blog/[slug]` and `/blog/rss.xml` are prerendered with a 300s ISR window,
 * so they run this once per window rather than per visitor. `/blog` itself is
 * the exception: it reads `searchParams` to seed the filter state from a
 * shared `?q=&category=` link, and reading them opts a route out of the full
 * route cache entirely — so the index does run one query per request.
 *
 * That is an accepted trade, not an oversight. The alternatives are worse:
 * dropping `searchParams` means a shared filtered link renders unfiltered HTML
 * and only corrects itself after hydration, and wrapping this in
 * `unstable_cache` would add a staleness window that `revalidatePath("/blog")`
 * does not clear — so an editor would publish a post, see the admin confirm
 * it, and still not find it on the site. One indexed `where published = true`
 * against Neon is the cheaper problem.
 */
export async function getAllPosts(): Promise<BlogPost[]> {
  const fromDb = await readPublishedRows();

  // Database wins on a slug collision: publishing over a bundled slug is how
  // an editor replaces shipped content without a deploy.
  const bySlug = new Map<string, BlogPost>();
  for (const post of BUNDLED) bySlug.set(post.slug, post);
  for (const post of fromDb) bySlug.set(post.slug, post);

  return [...bySlug.values()].sort(byDateDesc);
}

/** The index only ever needs metadata; dropping bodies keeps the RSC payload small. */
export async function getPostSummaries(): Promise<BlogSummary[]> {
  const all = await getAllPosts();
  return all.map(({ content: _content, ...summary }) => summary);
}

export async function getPost(slug: string): Promise<BlogPost | null> {
  const all = await getAllPosts();
  return all.find((p) => p.slug === slug) ?? null;
}

/**
 * Neighbours in reading order, for the previous/next footer.
 *
 * `previous` is the older post and `next` the newer one, matching the way the
 * index is ordered — so "next" always moves toward the top of the list.
 */
export async function getAdjacentPosts(
  slug: string
): Promise<{ previous: BlogSummary | null; next: BlogSummary | null }> {
  const all = await getAllPosts();
  const i = all.findIndex((p) => p.slug === slug);
  if (i === -1) return { previous: null, next: null };

  const strip = (p: BlogPost | undefined): BlogSummary | null => {
    if (!p) return null;
    const { content: _content, ...summary } = p;
    return summary;
  };

  return { previous: strip(all[i + 1]), next: strip(all[i - 1]) };
}

/**
 * Related posts, scored rather than merely same-category.
 *
 * Shared tags are weighted above a shared category because two "Study Abroad"
 * posts can be about a visa and a personal statement, while two posts tagged
 * `scholarships` are about the same thing whatever section they sit in. Ties
 * break toward the newer post.
 *
 * Always returns `limit` items where the blog has them: a "Related" heading
 * followed by one card reads as a bug, and falling back to recent posts is
 * more useful to a reader than showing nothing.
 */
export async function getRelatedPosts(slug: string, limit = 3): Promise<BlogSummary[]> {
  const all = await getAllPosts();
  const current = all.find((p) => p.slug === slug);
  if (!current) return [];

  const tags = new Set(current.tags.map((t) => t.toLowerCase()));

  const scored = all
    .filter((p) => p.slug !== slug)
    .map((post) => {
      const shared = post.tags.filter((t) => tags.has(t.toLowerCase())).length;
      const score = shared * 2 + (post.category === current.category ? 1 : 0);
      const { content: _content, ...summary } = post;
      return { summary, score };
    })
    .sort((a, b) => b.score - a.score || byDateDesc(
      { ...a.summary, content: "" } as BlogPost,
      { ...b.summary, content: "" } as BlogPost
    ));

  return scored.slice(0, limit).map((s) => s.summary);
}

/** Every category that currently has at least one post, in taxonomy order. */
export function categoriesFor(items: Array<{ category: string }>): string[] {
  const present = new Set(items.map((i) => i.category));
  return ["All", ...CATEGORIES.filter((c) => present.has(c))];
}

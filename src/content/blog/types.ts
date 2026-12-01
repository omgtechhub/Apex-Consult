/**
 * Blog content model.
 * ----------------------------------------------------------------------------
 * One shape, two sources. `src/lib/blog.ts` reads the `posts` table and the
 * bundled articles in this folder and normalises BOTH into `BlogPost`, so every
 * component downstream — cards, the index, the article page, the RSS feed —
 * renders an editor's draft and a hand-written article through exactly the same
 * code path.
 *
 * That is the whole point of putting the type here rather than inferring it
 * from either source: the moment the two diverge, one of them stops rendering
 * and nobody finds out until a reader does.
 */

import type { blur } from "@/lib/imageBlur";

/** Basename of a photograph in `/public/images`, without extension. */
export type CoverImage = keyof typeof blur;

/**
 * A resolved cover image, ready to hand to `next/image`.
 *
 * WHY THIS IS AN OBJECT AND NOT JUST A `CoverImage` KEY
 *
 * It used to be the key, and every component built the path itself with
 * `/images/${post.cover}.jpg`. That stopped working the moment covers could
 * also be uploaded: an upload lives at `/api/media/<uuid>`, has no entry in
 * `imageBlur.ts`, and has its own blur placeholder generated at upload time.
 *
 * Resolving once — in `resolveCover()` — means every consumer takes `src` and
 * `blurDataURL` and does not care which of the two kinds it is holding. The
 * alternative was a `post.cover.startsWith("/")` check repeated in the card,
 * the article page, the JSON-LD and the RSS feed, which is four places to
 * forget.
 */
export type Cover = {
  /** Absolute site path. `/images/foo.jpg` or `/api/media/<uuid>`. */
  src: string;
  /**
   * Inline placeholder, where one exists. Bundled photographs always have
   * one; an upload has one unless it predates the blur column.
   */
  blurDataURL?: string;
  /** Set only for a bundled photograph, so callers can tell them apart. */
  key?: CoverImage;
};

/**
 * A byline.
 *
 * Mirrors the `team` list on /about. Articles reference an author by key rather
 * than embedding the name, so a role change is one edit here instead of eight
 * across the article files — and so the blog can never credit someone with a
 * title the about page contradicts.
 */
export type Author = {
  key: string;
  name: string;
  role: string;
  /** Monogram for the avatar. The site has no staff photography. */
  initials: string;
  /** One line, shown in the author card under an article. */
  bio: string;
};

export type BlogPost = {
  slug: string;
  title: string;
  /** Plain text. Used on cards, in `<meta name="description">` and in RSS. */
  excerpt: string;
  /** Must be one of `CATEGORIES`; drives the index filter and the card chip. */
  category: string;
  tags: string[];
  cover: Cover;
  author: Author;
  /** ISO 8601 date-only, e.g. "2025-01-15". Sorted and formatted downstream. */
  date: string;
  /** ISO 8601. Present only when the article has been revised since publishing. */
  updated?: string;
  /** Minutes, from `estimateReadTime`. Never hand-written — it drifts. */
  readTime: number;
  /** Promoted to the lead slot on the index. At most one is used as the lead. */
  featured: boolean;
  /** Markdown. Rendered by `src/lib/article.tsx`. */
  content: string;
  /**
   * Where this post came from.
   *
   * Carried through so the article page can decide what it is allowed to assume
   * about the body — a bundled article is written against the renderer's full
   * syntax, a CMS draft is whatever an editor typed — and so a future admin
   * screen can tell the two apart without guessing by slug.
   */
  source: "bundled" | "cms";
};

/** A post with its body dropped. Everything the index and cards need, nothing more. */
export type BlogSummary = Omit<BlogPost, "content">;

/**
 * The category taxonomy.
 *
 * Deliberately a closed list rather than whatever distinct values the data
 * happens to contain. An open taxonomy grows a "Study abroad" next to the
 * "Study Abroad" that already exists, and the filter silently splits in two.
 * `normaliseCategory` in `src/lib/blog.ts` maps CMS input onto this list.
 */
export const CATEGORIES = [
  "Research",
  "Scholarships",
  "Study Abroad",
  "Data Analysis",
  "Academic Writing",
  "Career",
] as const;

export type Category = (typeof CATEGORIES)[number];

/**
 * What an article module in `./articles` exports.
 *
 * Authoring stays ergonomic: a bundled article names a photograph by key
 * (`cover: "student-focus"`) rather than constructing a `Cover` object with a
 * path and a base64 placeholder by hand. `./index.ts` resolves the key, and
 * computes `readTime`, when it assembles `BUNDLED`.
 */
export type ArticleSource = Omit<BlogPost, "readTime" | "source" | "cover"> & {
  cover: CoverImage;
};

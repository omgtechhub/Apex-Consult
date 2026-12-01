import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo";
import { getPostSummaries } from "@/lib/blog";

/**
 * sitemap.xml
 * ----------------------------------------------------------------------------
 * Enumerated by hand rather than crawled, because the two dynamic sections get
 * their content from different places and only one of them is trustworthy:
 *
 *   /services/[slug] — `serviceData`, a literal in the page module. Stable.
 *   /blog/[slug]     — `getPostSummaries()`, the same read the blog itself
 *                      uses. Previously this was a hand-copied list of slugs
 *                      "mirroring the `posts` literal in blog/page.tsx",
 *                      which is a guarantee no file can keep: the literal is
 *                      gone, posts are now editable through /admin/posts, and
 *                      a duplicated list would have gone stale the first time
 *                      anyone published anything. Each entry carries the
 *                      post's real `lastModified` instead of "now", which is
 *                      the field a crawler actually uses to decide whether to
 *                      refetch.
 *   /scholarships/[slug] — the Pipeline API, which currently publishes nothing
 *                          and is served from the curated fallback. Listing
 *                          those URLs would advertise pages whose content can
 *                          disappear the moment the API starts answering, so
 *                          only the index is listed.
 *
 * `priority` is deliberately sparse. It is a relative hint within one site, and
 * marking everything important means marking nothing important.
 */

const now = new Date();

/** Marketing and conversion surfaces, highest intent first. */
const CORE: Array<[path: string, priority: number, freq: MetadataRoute.Sitemap[number]["changeFrequency"]]> = [
  ["/", 1.0, "weekly"],
  ["/services", 0.9, "monthly"],
  ["/pricing", 0.9, "monthly"],
  ["/book", 0.9, "monthly"],
  ["/contact", 0.8, "monthly"],
  ["/about", 0.7, "monthly"],
  ["/scholarships", 0.8, "daily"],
  ["/study-abroad", 0.8, "monthly"],
  ["/blog", 0.7, "weekly"],
  ["/faq", 0.7, "monthly"],
  ["/testimonials", 0.6, "monthly"],
  ["/resources", 0.6, "monthly"],
  // The affiliate programme is a genuine acquisition page, so it belongs in
  // the sitemap. The dashboard behind it does not, and is `noindex` anyway.
  ["/affiliate-program", 0.7, "monthly"],
];

/** Required for trust, not for ranking. */
const LEGAL = [
  "/privacy",
  "/terms",
  "/cookies",
  "/refund",
  // Linked from the registration form's consent checkbox, so it needs to be a
  // stable, indexable document rather than a modal.
  "/affiliate-program/terms",
];

/** Mirrors `serviceData` in src/app/services/[slug]/page.tsx. */
const SERVICE_SLUGS = [
  "project-writing",
  "proofreading",
  "research-assistance",
  "data-analysis",
  "cv-sop",
  "admission",
  "scholarship",
  "business-proposals",
  "journal-formatting",
  "assignments",
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = await getPostSummaries();

  return [
    ...CORE.map(([path, priority, changeFrequency]) => ({
      url: absoluteUrl(path),
      lastModified: now,
      changeFrequency,
      priority,
    })),

    ...SERVICE_SLUGS.map((slug) => ({
      url: absoluteUrl(`/services/${slug}`),
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),

    {
      url: absoluteUrl("/blog/rss.xml"),
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.3,
    },

    ...posts.map((post) => ({
      url: absoluteUrl(`/blog/${post.slug}`),
      lastModified: new Date(`${post.updated ?? post.date}T00:00:00Z`),
      changeFrequency: "monthly" as const,
      priority: post.featured ? 0.7 : 0.6,
    })),

    ...LEGAL.map((path) => ({
      url: absoluteUrl(path),
      lastModified: now,
      changeFrequency: "yearly" as const,
      priority: 0.3,
    })),
  ];
}

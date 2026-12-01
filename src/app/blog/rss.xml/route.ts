import { BLOG_REVALIDATE_SEC, getAllPosts } from "@/lib/blog";
import { SITE_DESCRIPTION, SITE_NAME, absoluteUrl } from "@/lib/seo";

/**
 * RSS 2.0 feed for the blog.
 * ----------------------------------------------------------------------------
 * Served from a route handler rather than a static file so it is generated
 * from the same `getAllPosts()` the pages use. A feed maintained separately
 * from the content is a feed that goes stale, and nobody notices because the
 * people reading it are not the people checking the site.
 *
 * `rss.xml` as a route segment: the proxy matcher in `src/proxy.ts` excludes
 * any path containing a dot, so this is never intercepted by the affiliate
 * redirect.
 */

/**
 * ISR window, in seconds.
 *
 * A LITERAL, not `BLOG_REVALIDATE_SEC`. Next reads segment config exports by
 * statically analysing the module at build time, so it cannot follow an
 * imported binding — `export const revalidate = BLOG_REVALIDATE_SEC` fails the
 * build outright with "Invalid segment configuration export detected". Keep
 * this in step with `BLOG_REVALIDATE_SEC` in `src/lib/blog.ts` by hand; it is
 * the one place the constant cannot reach.
 */
export const revalidate = 300;

/**
 * Escape for XML text and attribute content.
 *
 * Titles and excerpts can come from the `posts` table, so this is not a
 * formality — one ampersand in an editor's headline produces a feed that every
 * reader rejects as malformed, and XML parsers are not forgiving.
 */
function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function GET() {
  const posts = await getAllPosts();
  const self = absoluteUrl("/blog/rss.xml");

  const items = posts
    .map((post) => {
      const url = absoluteUrl(`/blog/${post.slug}`);
      return `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <description>${escapeXml(post.excerpt)}</description>
      <category>${escapeXml(post.category)}</category>
      <dc:creator>${escapeXml(post.author.name)}</dc:creator>
      <pubDate>${new Date(`${post.date}T09:00:00Z`).toUTCString()}</pubDate>
      <enclosure url="${absoluteUrl(post.cover.src)}" type="image/jpeg" length="0" />
    </item>`;
    })
    .join("\n");

  // `lastBuildDate` is the newest post's date, not `new Date()`. A feed whose
  // build date changes on every request looks perpetually updated to an
  // aggregator and defeats its own conditional-fetch logic.
  const newest = posts[0]?.date;

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${escapeXml(SITE_NAME)} — Blog</title>
    <link>${absoluteUrl("/blog")}</link>
    <description>${escapeXml(SITE_DESCRIPTION)}</description>
    <language>en</language>
    <atom:link href="${self}" rel="self" type="application/rss+xml" />
${newest ? `    <lastBuildDate>${new Date(`${newest}T09:00:00Z`).toUTCString()}</lastBuildDate>\n` : ""}${items}
  </channel>
</rss>
`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": `public, max-age=0, s-maxage=${BLOG_REVALIDATE_SEC}, stale-while-revalidate=86400`,
    },
  });
}

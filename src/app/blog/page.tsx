import type { Metadata } from "next";
import Link from "next/link";
import { Rss } from "lucide-react";
import { Reveal, Stagger, StaggerItem } from "@/components/motion/Reveal";
import { PageHero } from "@/components/layout/PageHero";
import { TextReveal } from "@/components/motion/TextReveal";
import { SoftBreak } from "@/components/ui/SoftBreak";
import { BlogIndex } from "@/components/blog/BlogIndex";
import { NewsletterForm } from "@/components/blog/NewsletterForm";
import { categoriesFor, getPostSummaries } from "@/lib/blog";
import { SITE_NAME, absoluteUrl } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Blog",
  description:
    "Practical guidance on research, academic writing, scholarships, study abroad and data analysis — written by the consultants who do this work every day.",
  alternates: {
    canonical: "./",
    types: { "application/rss+xml": [{ url: "/blog/rss.xml", title: `${SITE_NAME} — Blog` }] },
  },
};

/**
 * ISR. The index is a database read merged with bundled content, and neither
 * changes often — but /admin/posts calls `revalidatePath("/blog")` on publish,
 * so an editor's post appears immediately rather than waiting out this window.
 * The window is the backstop for anything that bypasses the admin UI.
 *
 * It is a LITERAL and not `BLOG_REVALIDATE_SEC`: Next resolves segment config
 * exports by static analysis at build time and cannot follow an imported
 * binding, so referencing the constant fails the build with "Invalid segment
 * configuration export detected". Keep the two in step by hand.
 */
export const revalidate = 300;

export default async function BlogPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string }>;
}) {
  const [{ q, category }, posts] = await Promise.all([searchParams, getPostSummaries()]);

  const categories = categoriesFor(posts);

  /**
   * Blog-level structured data.
   *
   * `Blog` with an `itemListElement` of `BlogPosting` stubs is what gets this
   * surface eligible for article-rich results. Each entry carries only what is
   * true from the summary — the full `BlogPosting` with body and author lives
   * on the article page, and duplicating a partial copy here would risk the
   * two disagreeing.
   */
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Blog",
    "@id": absoluteUrl("/blog#blog"),
    name: `${SITE_NAME} — Blog`,
    description:
      "Practical guidance on research, academic writing, scholarships, study abroad and data analysis.",
    url: absoluteUrl("/blog"),
    publisher: { "@type": "EducationalOrganization", name: SITE_NAME, url: absoluteUrl("/") },
    blogPost: posts.slice(0, 20).map((post) => ({
      "@type": "BlogPosting",
      headline: post.title,
      description: post.excerpt,
      url: absoluteUrl(`/blog/${post.slug}`),
      datePublished: post.date,
      ...(post.updated ? { dateModified: post.updated } : {}),
      image: absoluteUrl(post.cover.src),
      author: { "@type": "Person", name: post.author.name },
      keywords: post.tags.join(", "),
    })),
  };

  return (
    <div className="min-h-screen bg-canvas">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <PageHero image="library-desks">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8">
          <Reveal choreography="fade" duration={0.4}>
            <nav aria-label="Breadcrumb" className="mb-10 flex items-center gap-2 text-xs text-ink-400">
              <Link
                href="/"
                className="transition-colors duration-200 ease-standard hover:text-brand-500"
              >
                Home
              </Link>
              <span aria-hidden="true">/</span>
              <span className="text-white">Blog</span>
            </nav>
          </Reveal>

          <Stagger className="mb-14 max-w-2xl" each={0.09}>
            <StaggerItem choreography="blurRise">
              <div className="mb-4 flex items-center gap-2">
                <div className="h-px w-8 bg-gradient-to-r from-brand-500 to-transparent" />
                <span className="text-xs font-bold uppercase tracking-[0.2em] text-brand-500">
                  Insights
                </span>
              </div>
            </StaggerItem>

            <StaggerItem choreography="fade">
              <h1 className="mb-4 text-balance font-display text-[clamp(2rem,4vw,3.5rem)] font-black leading-tight text-white">
                Academic insights
                <SoftBreak />
                <TextReveal
                  text="worth reading."
                  mode="line"
                  delay={0.12}
                  className="bg-gradient-to-br from-brand-400 via-brand-500 to-brand-700 bg-clip-text text-transparent"
                />
              </h1>
            </StaggerItem>

            <StaggerItem choreography="blurRise" as="p" className="leading-relaxed text-ink-300">
              Research methodology, academic writing, scholarships, study abroad and data
              analysis — written by the PhDs and specialists who do this work every day, and
              kept specific enough to act on.
            </StaggerItem>
          </Stagger>
        </div>
      </PageHero>

      <div className="mx-auto max-w-[1400px] px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <BlogIndex
          posts={posts}
          categories={categories}
          /* Seeded from the URL so a shared `?q=…&category=…` link opens
             already filtered, and a refresh keeps the reader where they were.
             The component owns the state from there. */
          initialQuery={q ?? ""}
          initialCategory={category ?? "All"}
        />

        <NewsletterForm />

        <div className="mt-10 flex justify-center">
          <a
            href="/blog/rss.xml"
            className="group inline-flex items-center gap-2 text-xs font-medium text-ink-500 transition-colors duration-200 ease-standard hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
          >
            <Rss className="h-3.5 w-3.5" aria-hidden="true" />
            Subscribe by RSS
          </a>
        </div>
      </div>
    </div>
  );
}

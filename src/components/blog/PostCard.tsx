import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Clock } from "lucide-react";
import type { BlogSummary } from "@/content/blog/types";
import { formatPostDateShort } from "@/lib/post-utils";
import { cn } from "@/lib/utils";

/**
 * PostCard
 * --------
 * The one card the blog uses everywhere — the lead slot on the index, the
 * grid, and the related strip under an article. Three variants of one
 * component rather than three components, because the previous version had the
 * featured and regular card as separate JSX trees and they had already drifted
 * (one showed the date, the other did not; one had a category chip on the
 * image, the other below it).
 *
 * No "use client". It holds no state, so it renders on the server inside the
 * related strip and is equally usable from inside the client-side index — a
 * component with no hooks is valid in both environments, and keeping it out of
 * the client bundle where possible is free.
 *
 * THE WHOLE CARD IS ONE LINK, and the hover affordances are driven by `group`
 * rather than by nested interactive elements. Nested links inside a card are
 * the classic accessibility failure here: they multiply the tab stops per card
 * and a screen-reader user hears the same destination announced three times.
 */

type Variant = "lead" | "default" | "compact";

/**
 * Cover proportions per variant.
 *
 * The lead ratio widens as the viewport does, and that is the point. A single
 * ratio cannot serve both ends: `2/1` is a reasonable card on a phone and, at
 * a 1336px content column, becomes a 668px-tall photograph that fills the
 * whole viewport on a laptop — the reader scrolls past a picture to reach the
 * headline it belongs to. Flattening to `3.2/1` on large screens keeps the
 * lead card feeling like a promoted article rather than a billboard, while
 * `16/10` on a phone keeps the subject of the photograph recognisable.
 */
const ASPECT: Record<Variant, string> = {
  lead: "aspect-[16/10] sm:aspect-[2.4/1] lg:aspect-[3.2/1]",
  default: "aspect-[16/10]",
  compact: "aspect-[16/9]",
};

export function PostCard({
  post,
  variant = "default",
  /**
   * Forwarded to `<Image sizes>`. Getting this wrong is the single most common
   * cause of a card downloading a 2048px source for a 380px slot, so it is a
   * required-feeling prop with a conservative default rather than something a
   * caller can silently forget.
   */
  sizes = "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw",
  priority = false,
  className,
}: {
  post: BlogSummary;
  variant?: Variant;
  sizes?: string;
  priority?: boolean;
  className?: string;
}) {
  const isLead = variant === "lead";

  return (
    <Link
      href={`/blog/${post.slug}`}
      className={cn(
        "group relative flex h-full flex-col overflow-hidden border border-ink-200/60 bg-surface",
        "transition-[transform,box-shadow,border-color] duration-300 ease-standard",
        "hover:-translate-y-1 hover:border-brand-500/30 hover:shadow-layered",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
        isLead ? "rounded-3xl" : "rounded-2xl",
        className
      )}
    >
      {/* The aspect box reserves space before the image decodes, so a grid of
          cards never reflows as covers arrive. */}
      <div className={cn("relative overflow-hidden bg-ink-100", ASPECT[variant])}>
        <Image
          src={post.cover.src}
          alt=""
          fill
          sizes={sizes}
          priority={priority}
          /* Spread rather than `placeholder="blur" blurDataURL={…}`: Next
             throws when `placeholder="blur"` is set without a `blurDataURL`,
             and an uploaded cover may not carry one. Omitting both props is
             the supported way to say "no placeholder". */
          {...(post.cover.blurDataURL
            ? { placeholder: "blur" as const, blurDataURL: post.cover.blurDataURL }
            : {})}
          className="object-cover transition-transform duration-[600ms] ease-silk group-hover:scale-[1.04]"
        />

        {/* A scrim under the chip only. The chip sits on a photograph whose
            luminance is unknown, and a chip that is legible on a library
            interior can vanish on a sky. */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/35 to-transparent opacity-80"
        />

        <span className="absolute left-4 top-4 rounded-full bg-canvas/95 px-2.5 py-1 text-[11px] font-bold tracking-wide text-brand-600 shadow-sm backdrop-blur-sm">
          {post.category}
        </span>
      </div>

      <div className={cn("flex flex-1 flex-col", isLead ? "p-7 lg:p-9" : "p-6")}>
        <h3
          className={cn(
            "font-display font-black leading-[1.2] text-ink-950",
            "transition-colors duration-300 ease-standard group-hover:text-brand-600",
            isLead ? "mb-3 text-[1.5rem] lg:text-[1.75rem] text-balance" : "mb-2.5 text-[1.0625rem]"
          )}
        >
          {post.title}
        </h3>

        <p
          className={cn(
            "text-pretty leading-relaxed text-ink-600",
            isLead ? "mb-6 text-[0.95rem] line-clamp-3" : "mb-5 text-sm line-clamp-2"
          )}
        >
          {post.excerpt}
        </p>

        <div className="mt-auto flex items-center justify-between gap-3 text-xs text-ink-500">
          <div className="flex min-w-0 items-center gap-2">
            {isLead && (
              <>
                <span
                  aria-hidden="true"
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-400 to-brand-500 text-[10px] font-bold text-on-brand"
                >
                  {post.author.initials}
                </span>
                <span className="truncate font-medium text-ink-700">{post.author.name}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            {/* `<time>` carries the machine-readable date; the visible text
                stays in the compact form a reader actually wants. */}
            <time dateTime={post.date} className="whitespace-nowrap">
              {formatPostDateShort(post.date)}
            </time>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {post.readTime} min
            </span>
            <ArrowRight
              aria-hidden="true"
              className="h-4 w-4 text-brand-500 transition-transform duration-300 ease-standard group-hover:translate-x-1"
            />
          </div>
        </div>
      </div>
    </Link>
  );
}

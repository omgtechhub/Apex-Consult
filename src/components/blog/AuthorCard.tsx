import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { Author } from "@/content/blog/types";

/**
 * AuthorCard
 * ----------
 * The byline block under an article.
 *
 * It exists for one reason beyond politeness: on a page giving advice about
 * visas, money and academic integrity, who wrote it is part of the argument.
 * An unattributed article asking a reader to freeze ₦8m for 28 days is asking
 * for trust it has not offered any basis for.
 *
 * The avatar is a monogram rather than a photograph because the site has no
 * staff photography, and a stock portrait standing in for a named consultant
 * would be a straightforwardly false claim about a real person.
 */
export function AuthorCard({ author }: { author: Author }) {
  return (
    <aside className="mt-16 rounded-3xl border border-ink-200/60 bg-surface p-7 sm:p-8">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <span
          aria-hidden="true"
          className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-500 font-display text-lg font-black text-on-brand shadow-layered-brand"
        >
          {author.initials}
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-ink-500">
            Written by
          </p>
          <h2 className="mt-1 font-display text-lg font-black text-ink-950">{author.name}</h2>
          <p className="text-sm font-medium text-brand-600">{author.role}</p>
          <p className="mt-3 text-pretty text-sm leading-relaxed text-ink-600">{author.bio}</p>

          <Link
            href="/book"
            className="group mt-5 inline-flex items-center gap-2 text-sm font-semibold text-ink-950 transition-colors duration-200 ease-standard hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            Book a consultation with our team
            <ArrowRight
              aria-hidden="true"
              className="h-4 w-4 transition-transform duration-300 ease-standard group-hover:translate-x-1"
            />
          </Link>
        </div>
      </div>
    </aside>
  );
}

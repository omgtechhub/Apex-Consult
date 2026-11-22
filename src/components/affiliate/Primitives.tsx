import Link from "next/link";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Shared presentation for the affiliate and admin affiliate screens.
 * ----------------------------------------------------------------------------
 * SERVER COMPONENTS, deliberately — no `"use client"` anywhere in this file.
 *
 * A status pill and a figure in a box need no interactivity, so shipping them
 * as client components would add the whole affiliate UI to the JavaScript
 * bundle for the sake of rendering static markup. The dashboard's only client
 * components are the four that genuinely need state: the two forms, the
 * copy-to-clipboard button, and the withdrawal dialog.
 *
 * Everything draws from the tokens in globals.css — `ink-*`, `brand-*`,
 * `surface`, `canvas` — so these screens re-theme with the rest of the site
 * and follow it into dark mode without a single `dark:` class.
 */

/* -------------------------------------------------------------------------- */
/*  Status pill                                                              */
/* -------------------------------------------------------------------------- */

export type Tone = "neutral" | "positive" | "warning" | "critical" | "brand";

/**
 * Tone -> classes, in one place.
 *
 * The status metadata in `constants.ts` names a tone rather than a colour
 * precisely so this mapping can live here and change once. Each pairing is a
 * background, a border and a text colour chosen to clear AA on both the white
 * page and the dark-mode surface, which is why the text steps are 700/800
 * rather than the 500s the fills come from.
 */
const TONE_CLASSES: Record<Tone, string> = {
  neutral: "bg-ink-100 text-ink-700 border-ink-200",
  positive: "bg-emerald-50 text-emerald-800 border-emerald-200",
  warning: "bg-amber-50 text-amber-800 border-amber-200",
  critical: "bg-red-50 text-red-700 border-red-200",
  brand: "bg-brand-50 text-brand-500 border-brand-200",
};

export function StatusPill({
  tone = "neutral",
  children,
  className,
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*  Stat tile                                                                */
/* -------------------------------------------------------------------------- */

/**
 * One figure, its label and an optional explanation.
 *
 * `tabular-nums` on the value so a column of figures aligns on the digit
 * rather than jittering as values change width — the difference between a
 * dashboard that reads as a table and one that reads as a list of strings.
 */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  href,
  emphasis = false,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
  href?: string;
  /** Lifts the primary figure — used for the withdrawable balance. */
  emphasis?: boolean;
}) {
  const body = (
    <>
      <div className="mb-3 flex items-start justify-between gap-3">
        <span
          className={cn(
            "text-xs font-medium uppercase tracking-[0.12em]",
            emphasis ? "text-on-brand/70" : "text-ink-500",
          )}
        >
          {label}
        </span>
        {Icon ? (
          <Icon
            className={cn("h-4 w-4 shrink-0", emphasis ? "text-on-brand/80" : "text-brand-500")}
            aria-hidden
          />
        ) : null}
      </div>

      <div
        className={cn(
          "font-display text-3xl font-black tabular-nums",
          emphasis ? "text-on-brand" : "text-ink-950",
        )}
      >
        {value}
      </div>

      {hint ? (
        <p
          className={cn(
            "mt-2 text-xs leading-relaxed",
            emphasis ? "text-on-brand/70" : "text-ink-500",
          )}
        >
          {hint}
        </p>
      ) : null}
    </>
  );

  const shell = cn(
    "rounded-2xl border p-5 transition-all",
    emphasis
      ? "border-brand-600/40 bg-gradient-to-br from-brand-400 to-brand-500 shadow-layered-brand"
      : "border-ink-200/60 bg-surface",
    href && "hover:-translate-y-0.5 hover:border-brand-500/30 hover:shadow-layered",
  );

  if (href) {
    return (
      <Link href={href} className={cn(shell, "block")}>
        {body}
      </Link>
    );
  }

  return <div className={shell}>{body}</div>;
}

/* -------------------------------------------------------------------------- */
/*  Section + card                                                           */
/* -------------------------------------------------------------------------- */

export function Section({
  title,
  description,
  action,
  children,
  id,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className="mb-10 scroll-mt-24">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-ink-950">{title}</h2>
          {description ? (
            <p className="mt-1 max-w-2xl text-sm text-ink-600">{description}</p>
          ) : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export function Card({
  children,
  className,
  padded = true,
}: {
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border border-ink-200/60 bg-surface",
        padded && "p-5",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** The honest empty state: what this list is, and why it is empty. */
export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-ink-200 bg-surface px-6 py-12 text-center">
      {Icon ? <Icon className="mx-auto mb-3 h-6 w-6 text-ink-400" aria-hidden /> : null}
      <p className="font-display text-base font-bold text-ink-950">{title}</p>
      {body ? <p className="mx-auto mt-2 max-w-md text-sm text-ink-600">{body}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Responsive data table                                                    */
/* -------------------------------------------------------------------------- */

/**
 * A real `<table>` that works on a phone.
 *
 * Most of this site's traffic is mobile, and the usual answers to a table on a
 * 390px screen are both bad: horizontal scroll hides columns behind a gesture
 * nobody discovers, and `display: block` on the rows destroys the semantics
 * that make a table navigable with a screen reader.
 *
 * So the markup stays a table and the CELLS carry their own labels via
 * `data-label`, revealed by CSS only below the `sm` breakpoint (see
 * `.affiliate-table` in globals.css). Row and column relationships survive for
 * assistive technology at every width, and sighted users on a phone get a
 * stacked card per row with each value labelled.
 */
export function Table({
  head,
  children,
  caption,
}: {
  head: React.ReactNode[];
  children: React.ReactNode;
  /** Visually hidden, but read out — a table owes a screen reader a summary. */
  caption?: string;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-ink-200/60 bg-surface">
      <table className="affiliate-table w-full text-left text-sm">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead className="hidden sm:table-header-group">
          <tr className="border-b border-ink-200/60">
            {head.map((cell, i) => (
              <th
                key={i}
                scope="col"
                className="px-4 py-3 text-xs font-semibold uppercase tracking-[0.1em] text-ink-500"
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-200/60">{children}</tbody>
      </table>
    </div>
  );
}

export function Row({ children }: { children: React.ReactNode }) {
  return <tr className="block sm:table-row">{children}</tr>;
}

export function Cell({
  label,
  children,
  className,
  numeric = false,
}: {
  /** Shown as the field name when the row stacks on a phone. */
  label: string;
  children: React.ReactNode;
  className?: string;
  numeric?: boolean;
}) {
  return (
    <td
      data-label={label}
      className={cn(
        "block px-4 py-2 sm:table-cell sm:py-3 text-ink-700",
        numeric && "tabular-nums",
        className,
      )}
    >
      {children}
    </td>
  );
}

/* -------------------------------------------------------------------------- */
/*  Pagination                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Offset pagination with links, not a "load more" button.
 *
 * Plain `<Link>`s mean the list needs no client JavaScript at all, each page is
 * a URL that can be shared or reloaded, and the back button does what it
 * should. The trade is that a row inserted between page views can shift the
 * offset — acceptable for a history list, where the alternative (cursor
 * pagination) costs a client component and a stateful fetch for a list most
 * affiliates will never page past the first screen of.
 */
export function Pagination({
  basePath,
  page,
  pageSize,
  total,
  params = {},
}: {
  basePath: string;
  /** 1-based. */
  page: number;
  pageSize: number;
  total: number;
  /** Other query parameters to preserve across pages, e.g. a status filter. */
  params?: Record<string, string | undefined>;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;

  const href = (p: number) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value) search.set(key, value);
    }
    if (p > 1) search.set("page", String(p));
    const query = search.toString();
    return query ? `${basePath}?${query}` : basePath;
  };

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <nav
      className="mt-4 flex flex-wrap items-center justify-between gap-3"
      aria-label="Pagination"
    >
      <p className="text-xs text-ink-500 tabular-nums">
        Showing {from}–{to} of {total}
      </p>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link
            href={href(page - 1)}
            rel="prev"
            className="rounded-lg border border-ink-200 bg-canvas px-3 py-1.5 text-xs font-medium text-ink-700 transition-colors hover:border-brand-500/40 hover:text-brand-500"
          >
            Previous
          </Link>
        ) : null}
        <span className="rounded-lg px-3 py-1.5 text-xs text-ink-500 tabular-nums">
          Page {page} of {pages}
        </span>
        {page < pages ? (
          <Link
            href={href(page + 1)}
            rel="next"
            className="rounded-lg border border-ink-200 bg-canvas px-3 py-1.5 text-xs font-medium text-ink-700 transition-colors hover:border-brand-500/40 hover:text-brand-500"
          >
            Next
          </Link>
        ) : null}
      </div>
    </nav>
  );
}

/* -------------------------------------------------------------------------- */
/*  Authorisation refusal                                                    */
/* -------------------------------------------------------------------------- */

/**
 * What a consultant sees on an admin-only affiliate screen.
 *
 * A refusal that EXPLAINS rather than a redirect. Bouncing someone to the
 * dashboard without saying why produces the same support question every time,
 * and in this case the reason is a genuine policy worth stating: these screens
 * move money.
 *
 * This is presentation only. The real control is the `can(user, ...)` check in
 * each page and, independently, in each Server Action — rendering this
 * component is not what stops anything.
 */
export function NotPermitted({
  what = "The affiliate programme",
}: {
  what?: string;
}) {
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6">
      <h1 className="font-display text-lg font-bold text-amber-900">
        Administrators only
      </h1>
      <p className="mt-2 max-w-prose text-sm leading-relaxed text-amber-900">
        {what} is managed by administrators, because approving an affiliate,
        approving a commission and recording a payout all cause money to leave
        the business. Ask an administrator if you need something here.
      </p>
      <Link
        href="/admin"
        className="mt-4 inline-flex rounded-xl border border-amber-300 bg-white/70 px-4 py-2.5 text-sm font-semibold text-amber-900 transition-colors hover:bg-white"
      >
        Back to the dashboard
      </Link>
    </div>
  );
}

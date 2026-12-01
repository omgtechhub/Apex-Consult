import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { Info, Lightbulb, AlertTriangle, Sparkles } from "lucide-react";
import { slugify } from "@/lib/post-utils";

/**
 * Markdown renderer for blog articles.
 * ----------------------------------------------------------------------------
 * WHY THIS IS NOT `src/lib/markdown.tsx`
 *
 * That renderer exists for Scholarship Pipeline output: a narrow subset
 * (headings, bullets, bold, bare URLs) tuned to what an AI generator emits,
 * rendered at h3-and-below because the scholarship page already owns an h2.
 * Widening it would change the heading levels, the type scale and the spacing
 * on every scholarship page — a visible regression on a surface nobody asked
 * to change, in order to serve a different one.
 *
 * So this is a second renderer with a different contract: long-form prose, the
 * article is the page, headings start at h2, and the syntax set is the one the
 * articles in `src/content/blog` are actually written in.
 *
 * SUPPORTED SYNTAX
 *   ## / ### / ####     headings, each with a stable anchor id
 *   paragraphs          blank-line separated
 *   - / * and 1.        unordered and ordered lists
 *   > text              blockquote / pull quote
 *   > [!tip] Title      callout — note | tip | warning | key
 *   | a | b |           tables, with a header row
 *   ---                 horizontal rule
 *   **bold**  *italic*  `code`  [text](url)  bare URLs
 *
 * DELIBERATELY NOT SUPPORTED: raw HTML. Bodies can come from the `posts` table,
 * which an editor writes into, and piping that through `dangerouslySetInnerHTML`
 * would be a stored-XSS hole for the sake of markup nobody is typing. Every
 * branch below produces React elements, so content is escaped by construction.
 */

/* ── Block model ──────────────────────────────────────────────────────────── */

type CalloutKind = "note" | "tip" | "warning" | "key";

type Block =
  | { kind: "heading"; level: 2 | 3 | 4; text: string; id: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "quote"; lines: string[] }
  | { kind: "callout"; variant: CalloutKind; title: string | null; lines: string[] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "rule" };

const HEADING = /^(#{2,4})\s+(.*)$/;
const BULLET = /^[-*]\s+(.*)$/;
const ORDERED = /^\d+[.)]\s+(.*)$/;
const QUOTE = /^>\s?(.*)$/;
const CALLOUT = /^\[!(note|tip|warning|key)\]\s*(.*)$/i;
const TABLE_ROW = /^\|(.+)\|\s*$/;
const TABLE_DIVIDER = /^\|[\s:|-]+\|\s*$/;
const RULE = /^(---+|\*\*\*+)$/;

function splitRow(line: string): string[] {
  return line
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());
}

/**
 * Parse a Markdown body into blocks.
 *
 * Heading ids are assigned here rather than at render time so that
 * `extractHeadings` and the rendered article cannot disagree — a table of
 * contents whose links do not match the document's ids is worse than no table
 * of contents, because it looks like it works.
 */
export function parseArticle(source: string): Block[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  const usedIds = new Map<string, number>();

  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push({ kind: "paragraph", text: paragraph.join(" ").trim() });
    paragraph = [];
  };

  /** Stable, unique, and readable in the URL bar. */
  const makeId = (text: string) => {
    const base = slugify(text.replace(/[*`]/g, "")) || "section";
    const seen = usedIds.get(base) ?? 0;
    usedIds.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen + 1}`;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      continue;
    }

    if (RULE.test(trimmed)) {
      flushParagraph();
      blocks.push({ kind: "rule" });
      continue;
    }

    const heading = trimmed.match(HEADING);
    if (heading) {
      flushParagraph();
      const text = heading[2].trim();
      blocks.push({
        kind: "heading",
        level: heading[1].length as 2 | 3 | 4,
        text,
        id: makeId(text),
      });
      continue;
    }

    /* Tables. A run of `|…|` lines; the divider row is structural and dropped.
       Parsed before lists so a cell starting with "-" cannot open a list. */
    if (TABLE_ROW.test(trimmed)) {
      flushParagraph();
      const rows: string[][] = [];
      let j = i;
      for (; j < lines.length; j++) {
        const t = lines[j].trim();
        if (!TABLE_ROW.test(t)) break;
        if (TABLE_DIVIDER.test(t)) continue;
        rows.push(splitRow(t));
      }
      i = j - 1;

      if (rows.length) {
        blocks.push({ kind: "table", head: rows[0], rows: rows.slice(1) });
      }
      continue;
    }

    /* Blockquotes and callouts. The whole run is consumed at once so a
       multi-line quote renders as one element rather than one per line. */
    if (QUOTE.test(trimmed)) {
      flushParagraph();
      const quoted: string[] = [];
      let j = i;
      for (; j < lines.length; j++) {
        const match = lines[j].trim().match(QUOTE);
        if (!match) break;
        quoted.push(match[1].trim());
      }
      i = j - 1;

      const callout = quoted[0]?.match(CALLOUT);
      if (callout) {
        blocks.push({
          kind: "callout",
          variant: callout[1].toLowerCase() as CalloutKind,
          title: callout[2].trim() || null,
          // Blank lines inside a callout separate paragraphs; keep them.
          lines: quoted.slice(1),
        });
      } else {
        blocks.push({ kind: "quote", lines: quoted.filter(Boolean) });
      }
      continue;
    }

    /* Lists. Consumed as a run, and continuation lines indented under an item
       are folded into it — otherwise a bullet wrapped across two source lines
       becomes two bullets. */
    const bullet = trimmed.match(BULLET);
    const ordered = trimmed.match(ORDERED);
    if (bullet || ordered) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      const pattern = isOrdered ? ORDERED : BULLET;
      const items: string[] = [];

      let j = i;
      for (; j < lines.length; j++) {
        const raw = lines[j];
        const t = raw.trim();
        if (!t) break;

        const match = t.match(pattern);
        if (match) {
          items.push(match[1].trim());
          continue;
        }

        // An indented, non-bullet line continues the previous item.
        if (items.length && /^\s{2,}/.test(raw)) {
          items[items.length - 1] += ` ${t}`;
          continue;
        }

        break;
      }
      i = j - 1;

      blocks.push({ kind: "list", ordered: isOrdered, items });
      continue;
    }

    paragraph.push(trimmed);
  }

  flushParagraph();
  return blocks;
}

/* ── Table of contents ────────────────────────────────────────────────────── */

export type Heading = { id: string; text: string; level: 2 | 3 };

/**
 * The h2/h3 outline, for `TableOfContents`.
 *
 * h4 is excluded: at four levels the contents list becomes a second copy of
 * the article and stops being scannable, which is the only thing it is for.
 */
export function extractHeadings(source: string): Heading[] {
  return parseArticle(source)
    .filter(
      (b): b is Extract<Block, { kind: "heading" }> =>
        b.kind === "heading" && b.level <= 3
    )
    .map((b) => ({ id: b.id, text: b.text, level: b.level as 2 | 3 }));
}

/* ── Inline pass ──────────────────────────────────────────────────────────── */

/**
 * Split on every inline pattern at once.
 *
 * Running one pass per pattern lets whichever ran first swallow the others —
 * a URL inside a link label, bold inside a code span. One alternation over the
 * whole string makes the matches mutually exclusive by construction.
 *
 * Code is listed first so backticked text is captured before its contents can
 * be read as emphasis.
 */
const INLINE = new RegExp(
  [
    "(`[^`]+`)", // `code`
    "(\\[[^\\]]+\\]\\([^)\\s]+\\))", // [label](href)
    "(\\*\\*[^*]+\\*\\*)", // **bold**
    "(\\*[^*\\n]+\\*)", // *italic*
    "(https?://[^\\s<>()\\[\\]]+)", // bare URL
  ].join("|"),
  "g"
);

const LINK = /^\[([^\]]+)\]\(([^)\s]+)\)$/;

export function renderInline(text: string, keyPrefix = ""): ReactNode[] {
  return text
    .split(INLINE)
    .filter((part) => part !== undefined && part !== "")
    .map((part, i) => {
      const key = `${keyPrefix}${i}`;

      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        return (
          <code
            key={key}
            className="rounded-md border border-ink-200/70 bg-ink-100 px-1.5 py-0.5 font-mono text-[0.85em] text-ink-900"
          >
            {part.slice(1, -1)}
          </code>
        );
      }

      const link = part.match(LINK);
      if (link) {
        const [, label, href] = link;
        // Internal links go through <Link> for client navigation; external
        // ones get the noopener/noreferrer pairing.
        if (href.startsWith("/")) {
          return (
            <Link
              key={key}
              href={href}
              className="font-medium text-brand-600 underline decoration-brand-500/35 underline-offset-[3px] transition-colors duration-200 ease-standard hover:decoration-brand-500"
            >
              {label}
            </Link>
          );
        }
        return (
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-brand-600 underline decoration-brand-500/35 underline-offset-[3px] transition-colors duration-200 ease-standard hover:decoration-brand-500"
          >
            {label}
          </a>
        );
      }

      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return (
          <strong key={key} className="font-semibold text-ink-950">
            {part.slice(2, -2)}
          </strong>
        );
      }

      if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
        return (
          <em key={key} className="italic">
            {part.slice(1, -1)}
          </em>
        );
      }

      if (/^https?:\/\//.test(part)) {
        return (
          <a
            key={key}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            // `break-all`: these can be long query-string URLs, and one of them
            // unbroken is wider than the prose column and forces a scrollbar.
            className="break-all font-medium text-brand-600 underline decoration-brand-500/35 underline-offset-[3px] hover:decoration-brand-500"
          >
            {part}
          </a>
        );
      }

      return <Fragment key={key}>{part}</Fragment>;
    });
}

/* ── Callout styling ──────────────────────────────────────────────────────── */

/**
 * Callouts are tinted with `brand-*`, so they follow the theme with the rest of
 * the site — deep red on white, amber on near-black — rather than importing a
 * second accent palette into the middle of an article.
 *
 * `warning` is the exception and uses Tailwind's own `red-*`. The design system
 * reserves that family for error states precisely so a warning stays
 * distinguishable from the brand red; see the note on `ruby` in globals.css.
 */
const CALLOUT_STYLES: Record<
  CalloutKind,
  { icon: typeof Info; label: string; shell: string; iconClass: string }
> = {
  note: {
    icon: Info,
    label: "Note",
    shell: "border-ink-200/70 bg-surface",
    iconClass: "text-ink-500",
  },
  tip: {
    icon: Lightbulb,
    label: "Tip",
    shell: "border-brand-200/70 bg-brand-50",
    iconClass: "text-brand-500",
  },
  warning: {
    icon: AlertTriangle,
    label: "Watch out",
    shell: "border-red-300/60 bg-red-50 dark:bg-red-950/25",
    iconClass: "text-red-600 dark:text-red-400",
  },
  key: {
    icon: Sparkles,
    label: "Key point",
    shell: "border-brand-300/60 bg-gradient-to-br from-brand-50 to-brand-100/60",
    iconClass: "text-brand-500",
  },
};

/** Group a callout's lines into paragraphs on blank lines. */
function toParagraphs(lines: string[]): string[] {
  const out: string[] = [];
  let current: string[] = [];

  for (const line of lines) {
    if (!line.trim()) {
      if (current.length) out.push(current.join(" "));
      current = [];
      continue;
    }
    current.push(line.trim());
  }
  if (current.length) out.push(current.join(" "));

  return out;
}

/* ── Renderer ─────────────────────────────────────────────────────────────── */

/**
 * Prose sizing note
 * -----------------
 * Body copy is set at `text-[1.0625rem] leading-[1.75]` — a little above the
 * site's 1rem default and close to the 18px/1.7 that `body` establishes in
 * globals.css. Long-form reading is the one surface where the site's compact
 * UI scale is wrong: the same 14px that works in a card is tiring over 1,500
 * words.
 *
 * The column is capped at ~68ch by the page, not here, so this component can
 * also be dropped into a narrower slot without fighting its container.
 */
export function ArticleBody({ content }: { content: string }) {
  const blocks = parseArticle(content);

  return (
    <div className="text-[1.0625rem] leading-[1.75] text-ink-700">
      {blocks.map((block, i) => {
        switch (block.kind) {
          case "heading": {
            const Tag = (["h2", "h3", "h4"] as const)[block.level - 2];
            const size =
              block.level === 2
                ? "font-display text-[1.6rem] lg:text-[1.75rem] font-black tracking-[-0.01em] mt-14 mb-4"
                : block.level === 3
                  ? "font-display text-xl font-bold mt-10 mb-3"
                  : "text-base font-bold uppercase tracking-wide text-ink-600 mt-8 mb-2";

            return (
              <Tag
                key={i}
                id={block.id}
                /* `scroll-mt` clears the fixed 80px header, so a contents link
                   does not park the heading underneath it. The group/anchor
                   pair gives each heading a permalink that appears on hover —
                   visible to a mouse, and reachable by keyboard because the
                   anchor is focusable and unhides on focus. */
                className={`group relative scroll-mt-28 text-ink-950 first:mt-0 ${size}`}
              >
                <a
                  href={`#${block.id}`}
                  aria-label={`Link to section: ${block.text}`}
                  className="absolute -left-6 top-1/2 hidden -translate-y-1/2 text-brand-500 opacity-0 transition-opacity duration-200 ease-standard focus-visible:opacity-100 group-hover:opacity-100 lg:block"
                >
                  <span aria-hidden="true">#</span>
                </a>
                {renderInline(block.text, `h${i}-`)}
              </Tag>
            );
          }

          case "paragraph":
            return (
              <p key={i} className="mb-6 text-pretty last:mb-0">
                {renderInline(block.text, `p${i}-`)}
              </p>
            );

          case "list": {
            const Tag = block.ordered ? "ol" : "ul";
            return (
              <Tag
                key={i}
                className={`mb-6 space-y-2.5 pl-6 marker:font-semibold marker:text-brand-500 ${
                  block.ordered ? "list-decimal" : "list-disc"
                }`}
              >
                {block.items.map((item, j) => (
                  <li key={j} className="pl-1.5 text-pretty">
                    {renderInline(item, `l${i}-${j}-`)}
                  </li>
                ))}
              </Tag>
            );
          }

          case "quote":
            return (
              <blockquote
                key={i}
                className="my-8 border-l-[3px] border-brand-500/60 pl-6 font-display text-[1.15rem] italic leading-[1.6] text-ink-800"
              >
                {block.lines.map((line, j) => (
                  <p key={j} className="mb-2 last:mb-0">
                    {renderInline(line, `q${i}-${j}-`)}
                  </p>
                ))}
              </blockquote>
            );

          case "callout": {
            const style = CALLOUT_STYLES[block.variant];
            const Icon = style.icon;
            const paragraphs = toParagraphs(block.lines);

            return (
              <aside
                key={i}
                className={`my-8 rounded-2xl border p-5 sm:p-6 ${style.shell}`}
              >
                <div className="mb-2 flex items-center gap-2">
                  <Icon className={`h-4 w-4 shrink-0 ${style.iconClass}`} aria-hidden="true" />
                  <span className="text-xs font-bold uppercase tracking-[0.14em] text-ink-950">
                    {block.title ?? style.label}
                  </span>
                </div>
                <div className="text-[1rem] leading-[1.7] text-ink-700">
                  {paragraphs.map((text, j) => (
                    <p key={j} className="mb-3 text-pretty last:mb-0">
                      {renderInline(text, `c${i}-${j}-`)}
                    </p>
                  ))}
                </div>
              </aside>
            );
          }

          case "table":
            return (
              /* The wrapper scrolls, not the page. A five-column table at 360px
                 would otherwise widen the document and let the whole article be
                 dragged sideways. `tabindex` makes the scroll region reachable
                 by keyboard, which it must be if it can scroll at all. */
              <div
                key={i}
                tabIndex={0}
                role="region"
                aria-label="Table"
                className="-mx-4 my-8 overflow-x-auto px-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 sm:mx-0 sm:px-0"
              >
                <table className="w-full min-w-[32rem] border-collapse text-left text-[0.95rem]">
                  <thead>
                    <tr className="border-b-2 border-ink-200">
                      {block.head.map((cell, j) => (
                        <th
                          key={j}
                          scope="col"
                          className="py-3 pr-5 align-bottom text-xs font-bold uppercase tracking-[0.1em] text-ink-950 last:pr-0"
                        >
                          {renderInline(cell, `th${i}-${j}-`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, j) => (
                      <tr key={j} className="border-b border-ink-100 last:border-0">
                        {row.map((cell, k) => (
                          <td key={k} className="py-3 pr-5 align-top leading-[1.6] last:pr-0">
                            {renderInline(cell, `td${i}-${j}-${k}-`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case "rule":
            return <hr key={i} className="my-12 border-0 border-t border-ink-200" />;
        }
      })}
    </div>
  );
}

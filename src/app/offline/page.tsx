import type { Metadata } from "next";
import Link from "next/link";
import { CloudOff } from "lucide-react";
import { RetryButton } from "@/components/pwa/RetryButton";

/**
 * The offline fallback.
 * ----------------------------------------------------------------------------
 * Precached by `public/sw.js` at install, and served for any navigation that
 * cannot reach the network and has no cached copy.
 *
 * Deliberately static and dependency-free: no database read, no API call, no
 * images beyond an icon. It has to render from the cache with no network at
 * all, so anything it needs to fetch is something it cannot have.
 *
 * `noindex`, because this page exists to be shown instead of a real one. A
 * crawler that reached it and indexed it would be advertising "you are
 * offline" as a result for the site.
 */
export const metadata: Metadata = {
  title: "You are offline",
  description: "This page is not available without a connection.",
  robots: { index: false, follow: false },
};

/** No request-time work at all — this must be a fully static document. */
export const dynamic = "force-static";

export default function OfflinePage() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center bg-canvas px-4 py-24">
      <div className="w-full max-w-md text-center">
        <div
          aria-hidden="true"
          className="mx-auto mb-7 grid h-16 w-16 place-items-center rounded-2xl border border-ink-200 bg-surface"
        >
          <CloudOff className="h-7 w-7 text-brand-500" />
        </div>

        <h1 className="text-balance font-display text-[clamp(1.6rem,4vw,2.25rem)] font-black leading-tight text-ink-950">
          You&rsquo;re offline
        </h1>

        <p className="mx-auto mt-4 max-w-sm text-pretty leading-relaxed text-ink-600">
          We couldn&rsquo;t reach the network. Pages you have already opened are still
          available — anything new will load as soon as you have a connection again.
        </p>

        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <RetryButton />
          <Link
            href="/"
            className="w-full rounded-xl border border-ink-200 bg-surface px-6 py-3 text-sm font-semibold text-ink-950 transition-colors duration-200 ease-standard hover:border-brand-500/40 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas sm:w-auto"
          >
            Go to the homepage
          </Link>
        </div>

        <p className="mt-10 text-xs text-ink-500">
          Need us urgently? Call{" "}
          <a
            href="tel:+2347084321204"
            className="font-semibold text-brand-600 underline underline-offset-4"
          >
            +234 708 432 1204
          </a>
          .
        </p>
      </div>
    </div>
  );
}

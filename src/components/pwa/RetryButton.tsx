"use client";

/**
 * The "Try again" control on the offline page.
 *
 * A one-component client island so `/offline` itself stays a static server
 * component — it is precached by the service worker and must render with no
 * network, so the less of it that depends on anything, the better.
 *
 * `location.reload()` rather than a `<Link>`: the reader is already on the URL
 * they want and the only question is whether the network is back. A client-side
 * navigation to the same route would be answered from the router cache and
 * would appear to do nothing at all.
 */

import { RotateCw } from "lucide-react";

export function RetryButton() {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-6 py-3 text-sm font-semibold text-on-brand shadow-layered-brand transition-transform duration-200 ease-standard active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas sm:w-auto"
    >
      <RotateCw className="h-4 w-4" aria-hidden="true" />
      Try again
    </button>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Re-renders the status screen on an interval until the verdict arrives.
 * ----------------------------------------------------------------------------
 * The approval decision is made on the request path, not by a scheduler (see
 * `src/lib/affiliate/auto-approve.ts`), so what stands between a held
 * applicant and their dashboard is literally one more request. Asking them to
 * press refresh would work — and would also leave them staring at a page
 * wondering how long to keep pressing it.
 *
 * `router.refresh()` re-runs the server layout, which re-runs the screen. The
 * layout then renders the dashboard instead of this screen, and the component
 * unmounts itself along with the page it was waiting on.
 *
 * WHY IT STOPS
 *
 * Polling that never stops is a tab left open overnight sending ten thousand
 * requests. It stops when the hold window has comfortably passed, because
 * after that the answer is "a person is going to read this", and no amount of
 * polling changes it. The countdown is honest about which of the two is
 * happening.
 */
export function StatusAutoRefresh({
  /** Seconds until the hold window elapses, from the server's clock. */
  readyInSeconds,
}: {
  readyInSeconds: number;
}) {
  const router = useRouter();

  // One second past the window, so the request that follows is certain to see
  // an elapsed hold rather than racing the boundary.
  const [remaining, setRemaining] = useState(Math.max(0, Math.ceil(readyInSeconds)) + 1);
  const [attempts, setAttempts] = useState(0);

  /* The countdown. --------------------------------------------------------- */
  useEffect(() => {
    if (remaining <= 0) return;
    const id = window.setTimeout(() => setRemaining((r) => r - 1), 1000);
    return () => window.clearTimeout(id);
  }, [remaining]);

  /* The refresh, once the window has passed. ------------------------------- */
  useEffect(() => {
    if (remaining > 0) return;
    // Six tries, eight seconds apart: just under a minute of grace past the
    // window for a slow database or a cold serverless instance, then stop.
    if (attempts >= 6) return;

    const id = window.setTimeout(() => {
      setAttempts((a) => a + 1);
      router.refresh();
    }, attempts === 0 ? 500 : 8000);

    return () => window.clearTimeout(id);
  }, [remaining, attempts, router]);

  const label =
    remaining > 0
      ? `Checking automatically in ${remaining}s`
      : attempts < 6
        ? "Checking now…"
        : "Still checking — this one needs a person";

  return (
    <p
      className="mt-5 flex items-center gap-2 text-xs font-medium"
      // Announced politely rather than assertively: it updates every second,
      // and an assertive region would interrupt a screen reader constantly.
      aria-live="polite"
    >
      <span
        aria-hidden
        className={
          attempts < 6
            ? "h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-current"
            : "h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-50"
        }
      />
      {label}
    </p>
  );
}

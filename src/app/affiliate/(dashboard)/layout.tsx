import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertCircle, Clock, ShieldOff, XCircle } from "lucide-react";

import { getAffiliate } from "@/lib/affiliate/auth";
import { autoApproveAffiliate, holdSeconds } from "@/lib/affiliate/auto-approve";
import { AFFILIATE_STATUS_META } from "@/lib/affiliate/constants";
import { AffiliateShell } from "@/components/affiliate/AffiliateShell";
import { StatusAutoRefresh } from "@/components/affiliate/StatusAutoRefresh";

export const metadata: Metadata = {
  title: { default: "Affiliate dashboard", template: "%s · Altivance Affiliate" },
  // Every page behind this layout is personal and must never be indexed.
  robots: { index: false, follow: false },
};

/**
 * The affiliate gate.
 * ----------------------------------------------------------------------------
 * A server layout, not `middleware.ts`, for exactly the reason given on
 * `src/app/admin/(app)/layout.tsx`: Next middleware runs on the Edge runtime
 * where `pg` and `node:crypto` are unavailable, so it could only test whether
 * *some* cookie exists — which is not authentication. Checking here means
 * every nested route is verified against the database on each request, so a
 * suspended affiliate is locked out immediately rather than whenever their
 * 30-day session happens to expire.
 *
 * It lives in the `(dashboard)` route group so `/affiliate/login` and
 * `/affiliate/register`, which sit outside the group, are not wrapped by it.
 * Guarding `affiliate/layout.tsx` instead would wrap the login page too, and
 * every redirect to it would hit the same guard — an infinite loop that only
 * appears once you are signed out.
 *
 * A NON-APPROVED AFFILIATE IS NOT REDIRECTED. They get a status screen that
 * says where their application stands. Bouncing them to a login page that
 * accepts their correct password and then does nothing visible is the single
 * most common way a gated dashboard wastes a support conversation.
 */
export default async function AffiliateDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const affiliate = await getAffiliate();

  if (!affiliate) redirect("/affiliate/login");

  /**
   * The third trigger point for automated approval.
   *
   * A pending affiliate looking at their own status screen IS the sweep: the
   * screen re-runs here, on this request, so the page that renders a moment
   * later is the dashboard rather than another apology. Together with the
   * registration and sign-in triggers this is why the programme needs no cron
   * job — see `@/lib/affiliate/auto-approve` for the whole argument.
   *
   * Only for `pending`. A rejected or suspended account is a human decision
   * and is never revisited by the automation.
   *
   * The write happens during a render, which is allowed and is not the
   * `cookies()`-during-render restriction: no request-scoped store is being
   * mutated, only a row. Wrapped, because a screening failure must still
   * produce a status screen rather than a 500 on someone's own dashboard.
   */
  let status = affiliate.status;
  let heldFor: number | null = null;

  if (status === "pending") {
    try {
      const decision = await autoApproveAffiliate(affiliate.id);

      if (decision.outcome === "approved") {
        status = "approved";
      } else if (decision.outcome === "held") {
        // Measured by `autoApproveAffiliate`, not here: reading the clock
        // during a render is reaching for an impure value.
        heldFor = decision.readyInSeconds;
      }
    } catch (error) {
      console.error("[affiliate] automated screening failed on the status screen:", error);
    }
  }

  if (status !== "approved") {
    return (
      <StatusScreen
        affiliate={{ ...affiliate, status }}
        heldFor={heldFor}
        maxHold={await holdSeconds()}
      />
    );
  }

  return (
    <AffiliateShell
      name={affiliate.name}
      email={affiliate.email}
      referralCode={affiliate.referralCode}
    >
      {children}
    </AffiliateShell>
  );
}

/* -------------------------------------------------------------------------- */

const STATUS_ICON = {
  pending: Clock,
  rejected: XCircle,
  suspended: ShieldOff,
  approved: AlertCircle,
} as const;

/**
 * What a pending, rejected or suspended affiliate sees instead of a dashboard.
 *
 * It shows the admin's reason where one was given — `statusReason` — because
 * "suspended" with no explanation generates a support message every single
 * time, and the admin screen asks for that reason precisely so this page can
 * answer the question.
 */
function StatusScreen({
  affiliate,
  heldFor,
  maxHold,
}: {
  affiliate: { name: string; status: "pending" | "rejected" | "suspended" | "approved"; statusReason: string | null; referralCode: string };
  /** Seconds left on the cooling-off window, or null when there is none. */
  heldFor?: number | null;
  /** The configured hold, used to word the pending copy honestly. */
  maxHold?: number;
}) {
  const meta = AFFILIATE_STATUS_META[affiliate.status];
  const Icon = STATUS_ICON[affiliate.status];

  /**
   * A pending affiliate is in one of two genuinely different situations, and
   * one message cannot describe both honestly:
   *
   *   - inside the cooling-off window — approval is coming, on a clock;
   *   - referred by the screen — a person has to read it, and no amount of
   *     waiting will change that.
   *
   * `heldFor` is non-null only in the first case, because only the held
   * outcome carries a ready time. Telling the second group to wait five
   * minutes would be a lie they discover five minutes later.
   */
  const held = affiliate.status === "pending" && heldFor !== null && heldFor !== undefined;

  const blurb = held
    ? `Your application passed our automated checks. It is approved in ${
        heldFor! < 60
          ? `${Math.max(heldFor!, 1)} seconds`
          : `about ${Math.ceil(heldFor! / 60)} minute${heldFor! >= 120 ? "s" : ""}`
      } — this page updates itself.`
    : affiliate.status === "pending" && (maxHold ?? 0) === 0
      ? "One detail on your application needs a person to look at it, so it is in our review queue rather than approved automatically. We will not keep you waiting long."
      : meta.blurb;

  const tone =
    meta.tone === "warning"
      ? "border-amber-200 bg-amber-50 text-amber-900"
      : meta.tone === "critical"
        ? "border-red-200 bg-red-50 text-red-900"
        : "border-ink-200 bg-surface text-ink-900";

  /*
   * Centred in the space BELOW the fixed nav, not in the viewport.
   *
   * With a symmetric `py-20` the optical centre sits behind the `h-16 lg:h-20`
   * bar, so a tall card's heading disappears underneath it. The asymmetric
   * padding moves the centre down by the height of the nav.
   */
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 pb-20 pt-24 lg:pt-32">
      <div className="w-full max-w-lg">
        <div className={`rounded-3xl border p-8 shadow-layered ${tone}`}>
          <Icon className="mb-4 h-7 w-7" aria-hidden />

          <h1 className="font-display text-2xl font-black">{meta.label}</h1>

          <p className="mt-3 text-sm leading-relaxed">
            Hello {affiliate.name.split(" ")[0]} — {blurb}
          </p>

          {affiliate.statusReason ? (
            <div className="mt-5 rounded-xl border border-current/20 bg-white/60 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.1em]">
                Note from our team
              </p>
              <p className="mt-1.5 text-sm leading-relaxed">{affiliate.statusReason}</p>
            </div>
          ) : null}

          {affiliate.status === "pending" ? (
            <div className="mt-5 rounded-xl border border-current/20 bg-white/60 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.1em]">
                Your referral code
              </p>
              <p className="mt-1 font-mono text-lg font-bold">{affiliate.referralCode}</p>
              <p className="mt-2 text-xs leading-relaxed">
                Please do not share it yet. Links are inert until the account is
                approved, so referrals made now would not be recorded.
              </p>
            </div>
          ) : null}

          {held ? <StatusAutoRefresh readyInSeconds={heldFor!} /> : null}

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/"
              className="rounded-xl border border-current/25 bg-white/60 px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-white"
            >
              Back to the site
            </Link>
            <Link
              href="/contact"
              className="rounded-xl px-4 py-2.5 text-sm font-semibold underline underline-offset-4"
            >
              Contact us
            </Link>
          </div>
        </div>

        <form action="/api/affiliate/logout" method="POST" className="mt-4 text-center">
          <button type="submit" className="text-xs text-ink-500 underline hover:text-ink-700">
            Sign out
          </button>
        </form>
      </div>
    </div>
  );
}

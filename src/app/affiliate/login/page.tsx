import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { getAffiliate } from "@/lib/affiliate/auth";
import { AffiliateLoginForm } from "@/components/affiliate/AuthForms";

export const metadata: Metadata = {
  title: "Affiliate sign in",
  description: "Sign in to your Altivance affiliate dashboard.",
  robots: { index: false, follow: true },
};

/**
 * `/affiliate/login`
 *
 * Outside the `(dashboard)` route group, so the gate in that group's layout
 * does not wrap this page — otherwise every redirect to the login page would
 * be caught by the guard that sent it here.
 *
 * An already-signed-in affiliate is bounced to the dashboard rather than shown
 * a login form. The dashboard layout then decides what they see, which keeps
 * the "are they approved?" question in exactly one place.
 */
export default async function AffiliateLoginPage() {
  const existing = await getAffiliate();
  if (existing) redirect("/affiliate/dashboard");

  /*
   * Centred in the space BELOW the fixed nav, not in the viewport.
   *
   * With a symmetric `py-20` the optical centre sits behind the `h-16 lg:h-20`
   * bar, so a tall card's heading disappears underneath it. The asymmetric
   * padding moves the centre down by the height of the nav.
   */
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 pb-20 pt-24 lg:pt-32">
      <div className="w-full max-w-md">
        <Link
          href="/affiliate-program"
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-600 transition-colors hover:text-brand-500"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Affiliate programme
        </Link>

        <div className="rounded-3xl border border-ink-200/60 bg-surface p-8 shadow-layered">
          <div className="mb-6 text-center">
            <Image
              src="/logo.png"
              alt=""
              width={40}
              height={40}
              className="mx-auto mb-3 h-10 w-10 object-contain"
            />
            <h1 className="font-display text-2xl font-black text-ink-950">
              Affiliate sign in
            </h1>
            <p className="mt-1.5 text-sm text-ink-600">
              Track your referrals, commissions and payouts.
            </p>
          </div>

          <AffiliateLoginForm />
        </div>

        <p className="mt-6 text-center text-xs leading-relaxed text-ink-500">
          This is the affiliate area. Altivance staff sign in at{" "}
          <Link href="/admin/login" className="underline hover:text-ink-700">
            /admin
          </Link>
          .
        </p>
      </div>
    </div>
  );
}

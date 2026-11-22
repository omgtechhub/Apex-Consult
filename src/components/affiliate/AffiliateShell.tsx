"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import {
  Banknote,
  LayoutDashboard,
  Landmark,
  LogOut,
  Receipt,
  Users,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { spring } from "@/lib/motion";

/**
 * Affiliate dashboard chrome.
 * ----------------------------------------------------------------------------
 * Deliberately the same shape as `AdminShell` — sidebar on desktop, a
 * horizontal scroller on mobile, the sliding `layoutId` indicator on the
 * active item. Two dashboards in one product that navigate differently is a
 * product that feels assembled from parts.
 *
 * It is NOT the same component, though. The admin shell takes a `StaffUser`
 * and filters its navigation by staff capability; this takes an affiliate and
 * has no capability model at all, because an affiliate has exactly one set of
 * screens. Generalising the two into one component would mean a props union
 * and a branch on every line, to save a sidebar.
 */

const NAV = [
  { href: "/affiliate/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/affiliate/referrals", label: "Referrals", icon: Users },
  { href: "/affiliate/commissions", label: "Commissions", icon: Receipt },
  { href: "/affiliate/withdrawals", label: "Withdrawals", icon: Banknote },
  { href: "/affiliate/bank", label: "Bank account", icon: Landmark },
];

export function AffiliateShell({
  name,
  email,
  referralCode,
  children,
}: {
  name: string;
  email: string;
  referralCode: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen bg-canvas">
      {/* The site nav is `fixed top-0` and `h-16 lg:h-20`, so it overlays the
          page rather than pushing it down. `pt-24 lg:pt-32` is the clearance
          every other canvas page uses (/scholarships, the blog post page,
          LegalShell): nav height plus a consistent band of air. Without it the
          first heading of every affiliate page sits underneath the nav. */}
      <div className="mx-auto flex max-w-[1400px] gap-8 px-4 pb-16 pt-24 sm:px-6 lg:px-8 lg:pt-32">
        {/* Sidebar */}
        <aside className="hidden w-60 shrink-0 lg:block">
          {/* Sticks below the nav, not under it. 32px clear of the
              `lg:h-20` bar, matching the gap the content keeps. */}
          <div className="sticky top-28">
            <Link href="/" className="mb-8 flex items-center gap-2.5">
              <Image
                src="/logo.png"
                alt=""
                width={32}
                height={32}
                className="h-8 w-8 object-contain"
              />
              <div>
                <div className="font-display text-sm font-bold text-ink-950">
                  ALTIVANCE
                </div>
                <div className="text-[10px] uppercase tracking-[0.15em] text-brand-500">
                  Affiliate
                </div>
              </div>
            </Link>

            <nav className="space-y-1" aria-label="Affiliate sections">
              {NAV.map((item) => {
                const active =
                  item.href === "/affiliate/dashboard"
                    ? pathname === "/affiliate/dashboard"
                    : pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors",
                      active
                        ? "text-ink-950"
                        : "text-ink-600 hover:bg-ink-100 hover:text-ink-950",
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="affiliate-nav-active"
                        className="absolute inset-0 rounded-xl bg-surface shadow-sm ring-1 ring-ink-200/60"
                        transition={spring.snappy}
                      />
                    )}
                    <item.icon className="relative z-10 h-4 w-4" aria-hidden />
                    <span className="relative z-10 font-medium">{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="mt-8 rounded-xl border border-ink-200/60 bg-surface p-4">
              <div className="text-sm font-semibold text-ink-950">{name}</div>
              <div className="truncate text-xs text-ink-500">{email}</div>
              <div className="mt-2 inline-flex rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-brand-500">
                {referralCode}
              </div>

              {/*
                A plain form POST, matching the admin sign-out. Works without
                JavaScript, and cannot be triggered by a third-party image tag
                the way a GET sign-out can.
              */}
              <form action="/api/affiliate/logout" method="POST" className="mt-3">
                <button
                  type="submit"
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-ink-200 px-3 py-2 text-xs font-medium text-ink-600 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden /> Sign out
                </button>
              </form>
            </div>

            <Link
              href="/affiliate-program"
              className="mt-4 block px-3 text-xs text-ink-500 transition-colors hover:text-brand-500"
            >
              Programme terms and FAQs
            </Link>
          </div>
        </aside>

        {/* Mobile header + section switcher */}
        <div className="min-w-0 flex-1">
          <div className="mb-6 lg:hidden">
            <div className="mb-4 flex items-center justify-between gap-3">
              <Link href="/" className="flex items-center gap-2">
                <Image
                  src="/logo.png"
                  alt=""
                  width={28}
                  height={28}
                  className="h-7 w-7 object-contain"
                />
                <span className="font-display text-sm font-bold text-ink-950">
                  Affiliate
                </span>
              </Link>
              <form action="/api/affiliate/logout" method="POST">
                <button
                  type="submit"
                  className="flex items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 py-1.5 text-xs font-medium text-ink-600"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden /> Sign out
                </button>
              </form>
            </div>

            <nav
              className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2"
              aria-label="Affiliate sections"
            >
              {NAV.map((item) => {
                const active =
                  item.href === "/affiliate/dashboard"
                    ? pathname === "/affiliate/dashboard"
                    : pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "whitespace-nowrap rounded-full border px-3.5 py-2 text-xs font-medium transition-colors",
                      active
                        ? "border-brand-500/40 bg-brand-50 text-brand-500"
                        : "border-ink-200 bg-surface text-ink-600",
                    )}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <main className="min-w-0">{children}</main>
        </div>
      </div>
    </div>
  );
}

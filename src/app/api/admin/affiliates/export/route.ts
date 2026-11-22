import { NextRequest, NextResponse } from "next/server";

import { getStaffUser, can } from "@/lib/auth";
import { db } from "@/db";
import { activityLog } from "@/db/schema";
import { affiliatePerformance, listCommissions } from "@/lib/affiliate/admin";
import { fromSubunit } from "@/lib/payments/paystack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * CSV export of affiliate reports.
 * ----------------------------------------------------------------------------
 * A route handler rather than a Server Action, because a download needs
 * `Content-Disposition` on a real HTTP response that the browser navigates to.
 * The report page links straight to it, so the download costs no client
 * JavaScript at all.
 *
 * AUTHORISED ON EVERY REQUEST. This is a URL, not a button — it can be
 * bookmarked, shared, or guessed — so it re-checks the session and the
 * capability itself rather than relying on the admin layout that rendered the
 * link. The export is also logged to `activity_log`, because a list of every
 * affiliate's earnings leaving the system is exactly the sort of thing that
 * should be attributable afterwards.
 */
export async function GET(request: NextRequest) {
  const user = await getStaffUser();

  if (!can(user, "manage-affiliates")) {
    return NextResponse.json({ error: "Not permitted" }, { status: 403 });
  }

  const requested = Number(request.nextUrl.searchParams.get("days"));
  const days = [7, 30, 90, 365].includes(requested) ? requested : 30;
  const kind = request.nextUrl.searchParams.get("kind") === "commissions"
    ? "commissions"
    : "performance";

  const stamp = new Date().toISOString().slice(0, 10);

  let csv: string;
  let filename: string;

  if (kind === "commissions") {
    const rows = await listCommissions({ limit: 100 });

    csv = toCsv(
      [
        "Commission ID",
        "Affiliate",
        "Affiliate code",
        "Client email",
        "Service",
        "Payment reference",
        "Stage",
        "Payment amount (NGN)",
        "Rate (%)",
        "Commission (NGN)",
        "Source",
        "Status",
        "Created",
        "Approved",
      ],
      rows.map((c) => [
        c.id,
        c.affiliateName,
        c.affiliateCode,
        c.customerEmail ?? "",
        c.service ?? "",
        c.paymentReference ?? "",
        c.milestone ?? "",
        // Naira with two decimals in the CSV, not kobo. A spreadsheet opened by
        // an accountant must read in the currency unit they work in; the kobo
        // integers stay in the database where the arithmetic happens.
        fromSubunit(c.eligibleAmountSubunit).toFixed(2),
        (c.rateBps / 100).toFixed(2),
        fromSubunit(c.amountSubunit).toFixed(2),
        c.source,
        c.status,
        c.createdAt?.toISOString() ?? "",
        c.approvedAt?.toISOString() ?? "",
      ]),
    );

    filename = `altivance-affiliate-commissions-${stamp}.csv`;
  } else {
    const rows = await affiliatePerformance(days);

    csv = toCsv(
      [
        "Affiliate ID",
        "Name",
        "Email",
        "Referral code",
        "Status",
        `Clicks (${days}d)`,
        `Leads (${days}d)`,
        `Conversions (${days}d)`,
        "Conversion rate (%)",
        `Referred revenue (NGN, ${days}d)`,
        `Commission (NGN, ${days}d)`,
        `Paid out (NGN, ${days}d)`,
      ],
      rows.map((p) => [
        p.id,
        p.name,
        p.email,
        p.referralCode,
        p.status,
        String(p.clicks),
        String(p.leads),
        String(p.conversions),
        p.clicks > 0 ? ((p.conversions / p.clicks) * 100).toFixed(1) : "",
        fromSubunit(p.revenueSubunit).toFixed(2),
        fromSubunit(p.commissionSubunit).toFixed(2),
        fromSubunit(p.paidOutSubunit).toFixed(2),
      ]),
    );

    filename = `altivance-affiliate-performance-${days}d-${stamp}.csv`;
  }

  await db.insert(activityLog).values({
    userId: user!.id,
    action: "exported an affiliate report",
    entityType: "report",
    entityId: kind,
    detail: `${days} days`,
  });

  return new NextResponse(csv, {
    headers: {
      // `charset=utf-8` and the BOM below: without them Excel on Windows
      // renders "₦" and any non-ASCII name as mojibake.
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      // A report of who earned what must never be cached by a proxy.
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Builds CSV text.
 *
 * Two details that matter and are usually got wrong:
 *
 * 1. A LEADING BOM (`﻿`). Excel on Windows ignores the charset in the
 *    Content-Type header and assumes the system codepage, so a name with an
 *    accent or a `₦` sign arrives corrupted. The BOM is what makes it read the
 *    file as UTF-8.
 *
 * 2. FORMULA INJECTION. A cell beginning `=`, `+`, `-` or `@` is executed as a
 *    formula when the file is opened — so a referral code or a client-supplied
 *    name of `=HYPERLINK(...)` becomes a live formula in the recipient's
 *    spreadsheet. Prefixing those with a tab neutralises it while leaving the
 *    value readable. These cells contain names and emails that came from a
 *    registration form, which makes this a real path, not a theoretical one.
 */
function toCsv(headers: string[], rows: string[][]): string {
  const escape = (value: string) => {
    const raw = value ?? "";
    const guarded = /^[=+\-@\t\r]/.test(raw) ? `\t${raw}` : raw;

    // Quote whenever the value could otherwise break the row, and double any
    // internal quotes — the standard CSV escape.
    return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
  };

  const lines = [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))];

  // CRLF line endings, which is what the CSV specification says and what
  // Excel expects.
  return `﻿${lines.join("\r\n")}\r\n`;
}

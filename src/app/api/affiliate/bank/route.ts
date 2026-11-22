import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { affiliateWithdrawals, affiliates } from "@/db/schema";
import { requireApprovedAffiliate } from "@/lib/affiliate/auth";
import { bankDetailsSchema } from "@/lib/affiliate/schemas";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/affiliate/rate-limit";

export const runtime = "nodejs";

/**
 * Bank account management.
 * ----------------------------------------------------------------------------
 * Where an affiliate's money gets sent. Two rules make this safe to expose:
 *
 *   1. The affiliate id comes from the SESSION, never from the body. There is
 *      no `affiliateId` parameter to tamper with, so this endpoint cannot be
 *      used to redirect someone else's payouts to your own account — which is
 *      the single highest-value attack on an affiliate programme.
 *
 *   2. Details cannot be changed while a withdrawal is open. An approved
 *      request has already snapshotted the destination, but a `requested` one
 *      is about to be reviewed by a human reading the current details, and
 *      changing them underneath that review is exactly how a payout goes to
 *      the wrong place with an audit trail that looks clean.
 */
export async function PUT(request: NextRequest) {
  const affiliate = await requireApprovedAffiliate();

  if (!affiliate) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const limit = rateLimit(`affiliate-bank:${affiliate.id}`, 8, 60 * 60_000);
  if (!limit.ok) {
    return tooManyRequests(limit, "Too many changes. Please try again later.");
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  const parsed = bankDetailsSchema.safeParse(body);

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};

    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (typeof field === "string" && !fieldErrors[field]) {
        fieldErrors[field] = issue.message;
      }
    }

    return NextResponse.json(
      { error: "Please check the highlighted fields", fieldErrors },
      { status: 422 },
    );
  }

  const [open] = await db
    .select({ id: affiliateWithdrawals.id })
    .from(affiliateWithdrawals)
    .where(
      and(
        eq(affiliateWithdrawals.affiliateId, affiliate.id),
        sql`${affiliateWithdrawals.status} IN ('requested', 'approved')`,
      ),
    )
    .limit(1);

  if (open) {
    return NextResponse.json(
      {
        error:
          "You have a withdrawal awaiting payment. Bank details can be changed once it has been settled.",
      },
      { status: 409 },
    );
  }

  await db
    .update(affiliates)
    .set({
      bankName: parsed.data.bankName,
      bankAccountName: parsed.data.bankAccountName,
      bankAccountNumber: parsed.data.bankAccountNumber,
      updatedAt: new Date(),
    })
    .where(eq(affiliates.id, affiliate.id));

  return NextResponse.json(
    { success: true, message: "Bank details saved." },
    { headers: { "Cache-Control": "no-store" } },
  );
}

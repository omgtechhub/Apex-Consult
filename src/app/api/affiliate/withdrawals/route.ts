import { NextRequest, NextResponse } from "next/server";

import { requireApprovedAffiliate } from "@/lib/affiliate/auth";
import { withdrawalRequestSchema } from "@/lib/affiliate/schemas";
import { cancelWithdrawal, requestWithdrawal } from "@/lib/affiliate/withdrawals";
import { formatKobo, nairaToKobo } from "@/lib/affiliate/constants";
import { rateLimit, tooManyRequests } from "@/lib/affiliate/rate-limit";

export const runtime = "nodejs";

/**
 * Withdrawal requests.
 * ----------------------------------------------------------------------------
 * The affiliate id comes from the SESSION. There is no parameter for it, so no
 * request can withdraw against someone else's balance.
 *
 * Everything that could go wrong financially is decided inside
 * `requestWithdrawal()`, in one transaction, behind a `SELECT … FOR UPDATE` on
 * the affiliate row. This route's job is to translate the outcome into a
 * message a person can act on — it does not, and must not, do any of the
 * checking itself, because a check here would be outside that transaction and
 * therefore racy.
 */
export async function POST(request: NextRequest) {
  const affiliate = await requireApprovedAffiliate();

  if (!affiliate) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  /**
   * Twenty requests per hour per affiliate.
   *
   * NOT a financial control — the ledger and the one-open-request rule are
   * that, and both are enforced inside a transaction where they cannot be
   * evaded. This limit exists only to stop a script making the endpoint take a
   * row lock a thousand times a minute.
   *
   * It was five, which was wrong: each rejection an affiliate learns from
   * ("below the minimum", "more than your balance", "you already have one
   * pending") consumes a slot, so someone feeling their way through the rules
   * hit the limit and got an opaque 429 instead of the answer. Twenty leaves
   * room to learn and is still no use to an attacker.
   */
  const limit = rateLimit(`affiliate-withdraw:${affiliate.id}`, 20, 60 * 60_000);
  if (!limit.ok) {
    return tooManyRequests(limit, "Too many withdrawal requests. Please try again later.");
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  const parsed = withdrawalRequestSchema.safeParse(body);

  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Enter a valid amount";
    return NextResponse.json({ error: message, fieldErrors: { amount: message } }, { status: 422 });
  }

  let amountSubunit: number;

  try {
    amountSubunit = nairaToKobo(parsed.data.amount);
  } catch {
    return NextResponse.json({ error: "Enter a valid amount" }, { status: 422 });
  }

  const outcome = await requestWithdrawal(affiliate.id, amountSubunit);

  if (outcome.state === "requested") {
    return NextResponse.json(
      {
        success: true,
        withdrawalId: outcome.withdrawalId,
        message: `Request for ${formatKobo(outcome.amountSubunit)} submitted. We review payouts within three working days.`,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  }

  /**
   * Each rejection gets its own wording and its own status code.
   *
   * "Insufficient funds" quotes the actual available balance, because the
   * commonest cause is an affiliate counting pending commissions as
   * withdrawable — and a message that just says "not enough" leaves them
   * staring at a dashboard that appears to disagree with it.
   */
  const responses = {
    "below-minimum": {
      status: 422,
      error:
        "minimumSubunit" in outcome
          ? `The minimum withdrawal is ${formatKobo(outcome.minimumSubunit)}.`
          : "That amount is below the minimum.",
    },
    "insufficient-funds": {
      status: 422,
      error:
        "availableSubunit" in outcome
          ? `You have ${formatKobo(outcome.availableSubunit)} available. Pending commissions become available once they are approved.`
          : "That is more than your available balance.",
    },
    "no-bank-details": {
      status: 409,
      error: "Add your bank account details before requesting a withdrawal.",
    },
    "not-approved": {
      status: 403,
      error: "This account cannot request withdrawals.",
    },
    "already-pending": {
      status: 409,
      error:
        "You already have a withdrawal awaiting payment. You can request another once it is settled.",
    },
    "implausible-amount": {
      status: 422,
      error: "Enter a valid amount.",
    },
  } as const;

  const response = responses[outcome.reason];

  return NextResponse.json(
    { error: response.error, fieldErrors: { amount: response.error } },
    { status: response.status, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * The affiliate cancelling their own pending request.
 *
 * Scoped to the session owner inside `cancelWithdrawal`, so a guessed id
 * cancels nothing. Only a `requested` withdrawal can be cancelled — once an
 * admin has approved it they may already be at the bank.
 */
export async function DELETE(request: NextRequest) {
  const affiliate = await requireApprovedAffiliate();

  if (!affiliate) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  let body: { id?: string };

  try {
    body = (await request.json()) as { id?: string };
  } catch {
    return NextResponse.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  if (!body.id || typeof body.id !== "string") {
    return NextResponse.json({ error: "Which request?" }, { status: 400 });
  }

  const result = await cancelWithdrawal(body.id, affiliate.id);

  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: 409 });
  }

  return NextResponse.json(
    { success: true, message: "Request cancelled and the amount returned to your balance." },
    { headers: { "Cache-Control": "no-store" } },
  );
}

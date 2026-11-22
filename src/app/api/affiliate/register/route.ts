import { NextRequest, NextResponse } from "next/server";

import { db } from "@/db";
import { affiliates } from "@/db/schema";
import { generateReferralCode } from "@/lib/affiliate/codes";
import { hashPassword } from "@/lib/affiliate/auth";
import { autoApproveAffiliate } from "@/lib/affiliate/auto-approve";
import { hashIp } from "@/lib/affiliate/secret";
import { affiliateRegisterSchema } from "@/lib/affiliate/schemas";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/affiliate/rate-limit";

/**
 * Affiliate registration.
 * ----------------------------------------------------------------------------
 * Creates the account as `pending`, then screens it.
 *
 * A code that works before anyone has looked at the application is a code
 * being used to promote the service in ways the programme forbids, with
 * commission already accruing — so nothing is live until the application has
 * been assessed. What changed is who assesses it: an application that passes
 * every automated check in `@/lib/affiliate/auto-approve` is approved inside
 * this request, and one that does not stays pending for a person, with the
 * reasons recorded against it.
 *
 * The screen runs AFTER the insert rather than before, because two of its
 * checks — duplicate phone number and applications per connection — are
 * queries against this same table, and the row has to exist to be excluded
 * from them by id. It also means a failure in the screen cannot lose an
 * application: the account is already saved, and sign-in re-runs the screen.
 *
 * `/api/affiliate/ref` enforces the same rule from the other end — it only
 * attributes to an `approved` affiliate — so an unapproved code is inert even
 * if someone shares it early.
 */

export const runtime = "nodejs";

/** A Postgres unique-constraint violation, with the constraint it names. */
type UniqueViolation = { code: "23505"; constraint?: string };

/**
 * Finds a unique-constraint violation in a thrown error, THROUGH the wrapper.
 *
 * This is the detail that matters: Drizzle does not rethrow the driver's error,
 * it wraps it in a `DrizzleQueryError` whose own `message` is "Failed query: …"
 * and which carries no `code`. The original pg error — with `code: "23505"` and
 * the `constraint` name — is on `.cause`.
 *
 * Inspecting only the top-level error therefore never matches, and a duplicate
 * registration answers 500 instead of "this email is already registered". The
 * chain is walked a couple of levels in case a future Drizzle version nests
 * it deeper.
 */
function uniqueViolation(error: unknown): UniqueViolation | null {
  let current: unknown = error;

  for (let depth = 0; depth < 3 && current; depth += 1) {
    if (typeof current === "object" && current !== null && "code" in current) {
      const candidate = current as { code?: unknown; constraint?: unknown };

      if (candidate.code === "23505") {
        return {
          code: "23505",
          constraint:
            typeof candidate.constraint === "string" ? candidate.constraint : undefined,
        };
      }
    }

    current = (current as { cause?: unknown })?.cause;
  }

  return null;
}

export async function POST(request: NextRequest) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body" }, { status: 400 });
  }

  const parsed = affiliateRegisterSchema.safeParse(body);

  if (!parsed.success) {
    // Field-level messages, so the form marks the offending input rather than
    // showing one generic failure above an apparently valid form. Same shape
    // as /api/payments/initialize, so the client handling is identical.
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

  const input = parsed.data;

  /**
   * Rate limited AFTER validation, and deliberately so.
   *
   * Charging the budget before validating means a person who mistypes their
   * phone number three times is locked out for an hour having never submitted
   * a valid application — and they have no way to know why. Only submissions
   * that would actually reach the database consume the quota, which is also
   * what the quota is protecting: the review queue, not the JSON parser.
   *
   * Eight per hour, not three. Three is inside the range a real applicant
   * reaches by correcting a password mismatch and a duplicate email; eight is
   * not, and is still useless to a script.
   */
  const limit = rateLimit(`affiliate-register:${clientIp(request) ?? "anon"}`, 8, 3_600_000);

  if (!limit.ok) {
    return tooManyRequests(limit, "Too many applications from this connection. Try again later.");
  }

  /**
   * Insert, and retry once on a referral-code collision.
   *
   * `generateReferralCode()` checks for a free code, but two registrations can
   * both see the same code as free — so the UNIQUE constraint is the real
   * guard and this loop is how a loser of that race recovers. Two attempts is
   * enough: a second collision on a freshly drawn code is vanishingly unlikely,
   * and an unbounded retry loop would hide a genuinely exhausted code space.
   */
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const referralCode = await generateReferralCode();

    try {
      const [created] = await db
        .insert(affiliates)
        .values({
          name: input.name,
          email: input.email,
          passwordHash: await hashPassword(input.password),
          phone: input.phone,
          referralCode,
          status: "pending",
          audience: input.audience,
          promotionPlan: input.promotionPlan,
          website: input.website || null,
          // The timestamp is what makes the terms enforceable later.
          termsAcceptedAt: new Date(),
          /**
           * Hashed with the server key, never the address itself. The screen
           * reads it to notice a burst of applications from one connection;
           * it is never displayed and never joined to anything personal.
           */
          signupIpHash: hashIp(clientIp(request)),
        })
        .returning({ id: affiliates.id, referralCode: affiliates.referralCode });

      /**
       * Screen it now, and tell the applicant what actually happened.
       *
       * Wrapped, because a failure here must not fail the registration. The
       * account exists and is valid; an unscreened application is simply one
       * that gets screened at sign-in instead, which is a few seconds later
       * rather than lost.
       */
      let decision: Awaited<ReturnType<typeof autoApproveAffiliate>> | null = null;

      if (created?.id) {
        try {
          decision = await autoApproveAffiliate(created.id);
        } catch (error) {
          console.error("[affiliate] automated screening failed at registration:", error);
        }
      }

      const message =
        decision?.outcome === "approved"
          ? "Approved. Your referral link is live — sign in to get it."
          : decision?.outcome === "held"
            ? `Application received. Your account is approved automatically in about ${Math.max(
                1,
                Math.round(decision.seconds / 60),
              )} minute${decision.seconds >= 120 ? "s" : ""} — sign in and the page will update.`
            : "Application received. One detail needs a person to look at it, so this one is in our review queue. Sign in at any time to see where it stands.";

      return NextResponse.json(
        {
          success: true,
          referralCode: created?.referralCode,
          /**
           * The status the account is in NOW, so the form can send an approved
           * applicant straight to sign-in instead of showing them a "we are
           * reviewing your application" message that is already untrue.
           *
           * The screen's reasons are deliberately not included. They name the
           * checks and their thresholds, which is a map for anyone probing the
           * screen; the applicant is told that a person will look, and the
           * reasons go to the admin queue.
           */
          status: decision?.outcome === "approved" ? "approved" : "pending",
          message,
        },
        { status: 201, headers: { "Cache-Control": "no-store" } },
      );
    } catch (error) {
      const violation = uniqueViolation(error);

      /**
       * Which constraint was violated decides the answer: a duplicate email is
       * the applicant's to fix, a duplicate referral code is ours, and they
       * must not be reported as the same thing.
       *
       * The constraint NAME is read from the error rather than matched against
       * its message. Postgres puts the constraint in a dedicated field, and
       * message-matching would break the moment a constraint is renamed or the
       * driver changes its wording.
       */
      if (violation?.constraint === "affiliates_email_unique") {
        return NextResponse.json(
          {
            error: "An application already exists for this email address.",
            fieldErrors: {
              email: "This email address is already registered. Try signing in instead.",
            },
          },
          { status: 409 },
        );
      }

      if (violation?.constraint === "affiliates_referral_code_unique" && attempt === 0) {
        // Referral-code collision. Draw another and try again.
        continue;
      }

      console.error("[affiliate] registration failed:", error);

      return NextResponse.json(
        { error: "We could not complete your application. Please try again." },
        { status: 500 },
      );
    }
  }

  return NextResponse.json(
    { error: "We could not complete your application. Please try again." },
    { status: 500 },
  );
}

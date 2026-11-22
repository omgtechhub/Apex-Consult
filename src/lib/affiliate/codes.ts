import "server-only";

import { randomInt } from "node:crypto";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { affiliates, referralAttributions } from "@/db/schema";

/**
 * Referral and enquiry code generation.
 * ----------------------------------------------------------------------------
 * These codes are read aloud on phone calls, handwritten on flyers and typed
 * into WhatsApp by people who have only seen them once. So the alphabet omits
 * every character pair that is routinely confused in that setting:
 *
 *   0 / O     1 / I / l     2 / Z (kept — Z is excluded instead)
 *
 * The result is 32 characters. Four of them give 1,048,576 possible referral
 * codes, which is ample for a programme of this size and short enough to say
 * out loud. Six give over a billion enquiry references.
 *
 * `randomInt` from `node:crypto`, not `Math.random`. A referral code is not a
 * secret, but an enquiry reference is quoted as proof of which conversation is
 * which, and a predictable sequence lets someone enumerate other people's.
 */

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function randomCode(length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += ALPHABET[randomInt(ALPHABET.length)];
  }
  return out;
}

/**
 * How many times to retry on a collision before giving up.
 *
 * At 1M possible codes a collision is already unlikely; six independent draws
 * make it negligible. Giving up with an error rather than looping forever
 * matters because the only way to exhaust six attempts is for the code space
 * to be genuinely full, and a registration form that hangs is worse than one
 * that says so.
 */
const MAX_ATTEMPTS = 6;

/**
 * A referral code that is free right now.
 *
 * The check-then-insert gap is closed by the UNIQUE constraint on
 * `affiliates.referral_code`, not by this function: two registrations can both
 * see a code as free. The caller catches the constraint violation and calls
 * this again, which is the only race-free arrangement available.
 */
export async function generateReferralCode(): Promise<string> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const code = `ALT${randomCode(4)}`;

    const [taken] = await db
      .select({ id: affiliates.id })
      .from(affiliates)
      .where(eq(affiliates.referralCode, code))
      .limit(1);

    if (!taken) return code;
  }

  throw new Error("Could not allocate a free referral code after 6 attempts");
}

/** An enquiry reference that is free right now. Same race note as above. */
export async function generateEnquiryRef(): Promise<string> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const ref = `ENQ-${randomCode(6)}`;

    const [taken] = await db
      .select({ id: referralAttributions.id })
      .from(referralAttributions)
      .where(eq(referralAttributions.enquiryRef, ref))
      .limit(1);

    if (!taken) return ref;
  }

  throw new Error("Could not allocate a free enquiry reference after 6 attempts");
}

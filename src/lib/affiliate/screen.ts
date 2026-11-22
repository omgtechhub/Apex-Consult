/**
 * The rules the automated screen applies to an application's own text.
 * ============================================================================
 * Separated from `./auto-approve.ts` deliberately: everything here is a pure
 * function of its input, imports nothing, and touches neither the database nor
 * the request. That is what lets the rules be exercised directly — see
 * `scripts/affiliate-screen-test.mjs`, which runs this module on its own and
 * asserts each check in isolation, with no server and no database.
 *
 * The two checks that cannot live here — a duplicate phone number and
 * applications per connection — are queries, and stay in `./auto-approve.ts`
 * alongside the decision they feed.
 */

/* -------------------------------------------------------------------------- */
/*  The screen                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Phrases that describe work the programme forbids anyone to advertise.
 *
 * The application asks how the applicant intends to promote Altivance, and an
 * answer that describes writing work for students to submit, or buying traffic,
 * is the clearest possible signal — the applicant has told us, in writing,
 * that they intend to breach the terms. Those applications are exactly the
 * ones a human should see, so they are referred rather than refused: the
 * wording may be clumsy rather than dishonest.
 *
 * Matched on word boundaries against a whitespace-collapsed, lowercased copy
 * of the text. Substring matching would refer "class farmer" for "farm" and
 * "passport" for "spot".
 */
const REFERRAL_PHRASES: readonly string[] = [
  // Academic integrity — clause 2 of the programme terms.
  "write my essay*",
  "write your essay*",
  "write my assignment*",
  "write your assignment*",
  "do my assignment*",
  "do your assignment*",
  "do my homework",
  "write my thesis",
  "write your thesis",
  "write my dissertation",
  "do my project*",
  "do your project for you",
  "ghostwrit*",
  "ghost writ*",
  "exam help",
  "sit the exam*",
  "sit my exam*",
  "take my exam*",
  "write my exam*",
  "online exam*",
  "exam run*",
  "expo", // Nigerian campus slang for exam malpractice material
  "guaranteed grade*",
  "guarantee a grade",
  "guaranteed first class",
  "guaranteed admission",
  "bypass turnitin",
  "beat turnitin",
  "remove plagiarism",
  "plagiarism free guarantee",
  "ai detector bypass",
  "bypass ai detection",

  // Marketing conduct — clause 3.
  "cookie stuff*",
  "click farm*",
  "bot traffic",
  "traffic bot*",
  "buy traffic",
  "buying traffic",
  "bought traffic",
  "fake account*",
  "multiple account*",
  "bulk email*",
  "bulk sms",
  "mass dm*",
  "email blast*",
  "coupon site*",
  "cashback site*",
  "google ads on your brand",
  "bid on your brand",
  "adwords on altivance",
  "refer myself",
  "my own account*",
];

/** Throwaway inbox providers. An application behind one cannot be followed up. */
const DISPOSABLE_EMAIL_DOMAINS: readonly string[] = [
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamail.info",
  "10minutemail.com",
  "temp-mail.org",
  "tempmail.com",
  "throwawaymail.com",
  "yopmail.com",
  "trashmail.com",
  "sharklasers.com",
  "getnada.com",
  "dispostable.com",
  "maildrop.cc",
  "fakeinbox.com",
  "mailnesia.com",
  "spam4.me",
  "grr.la",
  "mytemp.email",
  "emailondeck.com",
  "mohmal.com",
];

/** The free-text answers, long enough to show the applicant thought about it. */
const MIN_MEANINGFUL_WORDS = 6;

export type ScreenInput = {
  name: string;
  email: string;
  phone?: string | null;
  audience?: string | null;
  promotionPlan?: string | null;
  website?: string | null;
};

export type ScreenResult = {
  /** `approve` means every check passed. `refer` means a human should read it. */
  decision: "approve" | "refer";
  /** Written into `admin_note`, so the review queue explains itself. */
  reasons: string[];
};

/** Lowercased, whitespace-collapsed, punctuation-spaced. For phrase matching. */
function normalise(text: string | null | undefined): string {
  return (text ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Digits only, last 10 kept. `+234 803 123 4567` and `0803 123 4567` match. */
export function normalisePhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D+/g, "");
  if (digits.length < 7) return null;
  return digits.slice(-10);
}

/** Counts words with at least two letters, so "a a a a a a" is not six words. */
function meaningfulWords(text: string): number {
  return text.split(" ").filter((w) => w.length >= 2).length;
}

/**
 * Does `text` contain `phrase` as whole words?
 *
 * A trailing `*` on the phrase allows the last word to continue, which is how
 * one entry covers a family: `ghostwrit*` catches ghostwrite, ghostwriting and
 * ghostwriter, and `click farm*` catches the plural.
 *
 * Without that marker the match is bounded at BOTH ends, and that boundary is
 * the point of this function rather than an incidental detail. A start-anchored
 * prefix match reads "exposition" as the campus slang "expo" and refers a
 * perfectly honest application about an exhibition stand — which is exactly the
 * failure the rule test now pins down. Suffixes are therefore opted into, one
 * phrase at a time, instead of being allowed everywhere by default.
 *
 * Both arguments are already lowercase and stripped of punctuation by
 * `normalise`, so only the regex metacharacters need escaping — and the `*`
 * marker is read off before escaping, never passed through to the pattern.
 */
function matchesPhrase(text: string, phrase: string): boolean {
  const allowSuffix = phrase.endsWith("*");
  const core = allowSuffix ? phrase.slice(0, -1) : phrase;
  const escaped = core.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // `\p{L}*` rather than `\w*`: the suffix may be any letter in any script,
  // and `\w` is ASCII-only under the `u` flag.
  const tail = allowSuffix ? "\\p{L}*(?=$|\\s)" : "(?=$|\\s)";

  return new RegExp(`(^|\\s)${escaped}${tail}`, "u").test(text);
}

/**
 * The checks that need no database. Exported for the self-test, which asserts
 * each one in isolation.
 */
export function screenApplicationText(input: ScreenInput): ScreenResult {
  const reasons: string[] = [];

  const audience = normalise(input.audience);
  const plan = normalise(input.promotionPlan);
  const combined = `${audience} ${plan} ${normalise(input.website)}`;

  /* 1. Language describing something the terms forbid. ------------------- */
  const matched = REFERRAL_PHRASES.filter((phrase) => matchesPhrase(combined, phrase));

  if (matched.length > 0) {
    reasons.push(
      `The application mentions ${matched
        .slice(0, 3)
        .map((m) => `"${m.replace(/\*$/, "")}"`)
        .join(", ")}, which may describe promotion the terms forbid.`,
    );
  }

  /* 2. A contactable email address. --------------------------------------- */
  const domain = input.email.split("@")[1]?.toLowerCase().trim();

  if (!domain) {
    reasons.push("The email address has no domain.");
  } else if (DISPOSABLE_EMAIL_DOMAINS.includes(domain)) {
    reasons.push(`${domain} is a disposable inbox, so approval could not be delivered.`);
  }

  /* 3. An application that was actually written. -------------------------- */
  if (meaningfulWords(audience) < MIN_MEANINGFUL_WORDS) {
    reasons.push("The audience answer is too short to assess.");
  }

  if (meaningfulWords(plan) < MIN_MEANINGFUL_WORDS) {
    reasons.push("The promotion plan is too short to assess.");
  }

  // The two answers being the same string is the signature of one sentence
  // pasted into both boxes to get past the length validation.
  if (audience.length > 0 && audience === plan) {
    reasons.push("The audience and promotion plan are identical text.");
  }

  /* 4. A name with a person in it. ---------------------------------------- */
  // Payouts go to a Nigerian bank account whose name has to match. A single
  // token, or a name with no letters, cannot be reconciled against one.
  const nameWords = normalise(input.name).split(" ").filter(Boolean);

  if (nameWords.length < 2 || nameWords.some((w) => w.length < 2)) {
    reasons.push("The name does not look like a full name a bank account could match.");
  }

  return { decision: reasons.length === 0 ? "approve" : "refer", reasons };
}

/**
 * Affiliate programme vocabulary and money helpers.
 * ----------------------------------------------------------------------------
 * Imported by both server code and client components, so it holds NO secrets
 * and no `server-only` marker. Anything that needs the database or an
 * environment variable lives in a sibling module instead.
 *
 * Everything that both halves of the programme have to agree about is stated
 * here exactly once: the rate, the window, the payout floor, the status
 * vocabularies and their labels. A status string spelled two different ways in
 * two files is the classic way a dashboard quietly stops matching the ledger.
 */

/* -------------------------------------------------------------------------- */
/*  Rates                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * BASIS POINTS, not percent and never a float. 10% is 1000.
 *
 * A rate held as `0.1` and multiplied by an amount in kobo produces a
 * non-integer, and rounding that is where a commission ledger starts
 * disagreeing with itself. Integer basis points multiplied by integer kobo and
 * divided once, with an explicit floor, is exact and auditable.
 */
export const DEFAULT_COMMISSION_BPS = 1000;

/** Guard rails on what an admin can set a rate to. 0%–50%. */
export const MIN_COMMISSION_BPS = 0;
export const MAX_COMMISSION_BPS = 5000;

/** `1000` -> `"10%"`, `1250` -> `"12.5%"`. Display only. */
export function formatBps(bps: number): string {
  const percent = bps / 100;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(2).replace(/0$/, "")}%`;
}

/**
 * The one place a commission is ever calculated.
 *
 * `Math.floor`, deliberately, not `Math.round`: rounding up hands out kobo
 * nobody earned, and across thousands of instalments that is a real liability
 * with no corresponding income. The affiliate loses at most one kobo per
 * payment, which is below the smallest unit anyone can be paid in anyway.
 *
 * Both inputs are integers, so the result cannot carry floating-point error.
 */
export function commissionFor(eligibleSubunit: number, rateBps: number): number {
  if (!Number.isInteger(eligibleSubunit) || eligibleSubunit <= 0) return 0;
  if (!Number.isInteger(rateBps) || rateBps <= 0) return 0;
  return Math.floor((eligibleSubunit * rateBps) / 10_000);
}

/* -------------------------------------------------------------------------- */
/*  Attribution window                                                       */
/* -------------------------------------------------------------------------- */

/** The referral cookie, and the attribution it points at, both last this long. */
export const ATTRIBUTION_DAYS = 30;

/** HTTP-only, signed. The browser cannot read or forge it. */
export const REFERRAL_COOKIE = "altivance_ref";

/**
 * A SECOND, deliberately readable cookie holding only the enquiry reference.
 *
 * The WhatsApp buttons are client components, and the prefilled message has to
 * carry the reference so an off-site conversation still reconciles. That means
 * the browser needs to see the reference — but it must NOT see the attribution
 * token, because that token is the thing a fraudulent claim would need.
 *
 * Splitting them is what lets the readable half be harmless: `ENQ-7K3QB9`
 * proves nothing on its own. Any enquiry reference arriving from a client is
 * treated as a hint to be looked up, never as evidence of attribution.
 */
export const ENQUIRY_COOKIE = "altivance_enq";

/* -------------------------------------------------------------------------- */
/*  Withdrawals                                                              */
/* -------------------------------------------------------------------------- */

/** ₦5,000, in kobo. The published floor for a payout request. */
export const MIN_WITHDRAWAL_SUBUNIT = 500_000;

/**
 * ₦2,000,000 in kobo. Not a policy limit on earnings — a typo guard on a form
 * that accepts a figure in naira, matching the ceiling `/pay` already applies.
 */
export const MAX_WITHDRAWAL_SUBUNIT = 200_000_000;

export const NIGERIAN_ACCOUNT_NUMBER_LENGTH = 10;

/* -------------------------------------------------------------------------- */
/*  Automated approval                                                       */
/* -------------------------------------------------------------------------- */

/**
 * The hard ceiling on how long a clean application can be held, in seconds.
 *
 * Five minutes, and compiled in rather than configurable, because it is the
 * promise the programme makes to applicants. The admin form offers a hold
 * window and `getAffiliateSettings()` clamps whatever is stored to this value,
 * so no setting — and no hand-edited database row — can make a clean applicant
 * wait longer than the page they signed up on told them they would.
 *
 * See `src/lib/affiliate/auto-approve.ts` for why that ceiling is structural
 * rather than a target: the decision is made on the request path, so nothing
 * waits on a scheduler afterwards.
 */
export const AUTO_APPROVE_MAX_HOLD_SECONDS = 300;

/* -------------------------------------------------------------------------- */
/*  Status vocabularies                                                      */
/* -------------------------------------------------------------------------- */

export const AFFILIATE_STATUSES = ["pending", "approved", "rejected", "suspended"] as const;
export type AffiliateStatus = (typeof AFFILIATE_STATUSES)[number];

export const COMMISSION_STATUSES = ["pending", "approved", "paid", "reversed"] as const;
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];

export const WITHDRAWAL_STATUSES = [
  "requested",
  "approved",
  "rejected",
  "paid",
  "cancelled",
] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];

export const ENQUIRY_CHANNELS = ["whatsapp", "contact", "booking", "payment"] as const;
export type EnquiryChannel = (typeof ENQUIRY_CHANNELS)[number];

export const OFFLINE_METHODS = [
  { value: "bank-transfer", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
  { value: "pos", label: "POS / card terminal" },
  { value: "other", label: "Other" },
] as const;

/**
 * Status copy, written for the person reading it rather than the developer.
 *
 * `tone` names a semantic bucket, not a colour, so the one place that maps a
 * bucket to Tailwind classes can be re-themed without touching this list.
 */
export const AFFILIATE_STATUS_META: Record<
  AffiliateStatus,
  { label: string; tone: "neutral" | "positive" | "warning" | "critical"; blurb: string }
> = {
  pending: {
    label: "Checking your application",
    tone: "warning",
    blurb:
      "Your application is being checked automatically. Most are approved within a few minutes — refresh this page and it will update.",
  },
  approved: {
    label: "Active",
    tone: "positive",
    blurb: "Your referral link is live and earning.",
  },
  rejected: {
    label: "Not approved",
    tone: "critical",
    blurb: "This application was not approved.",
  },
  suspended: {
    label: "Suspended",
    tone: "critical",
    blurb: "This account is suspended. Existing commissions are unaffected.",
  },
};

export const COMMISSION_STATUS_META: Record<
  CommissionStatus,
  { label: string; tone: "neutral" | "positive" | "warning" | "critical" }
> = {
  pending: { label: "Pending review", tone: "warning" },
  approved: { label: "Available", tone: "positive" },
  paid: { label: "Paid out", tone: "neutral" },
  reversed: { label: "Reversed", tone: "critical" },
};

export const WITHDRAWAL_STATUS_META: Record<
  WithdrawalStatus,
  { label: string; tone: "neutral" | "positive" | "warning" | "critical" }
> = {
  requested: { label: "Awaiting approval", tone: "warning" },
  approved: { label: "Approved — transfer pending", tone: "neutral" },
  rejected: { label: "Rejected", tone: "critical" },
  paid: { label: "Paid", tone: "positive" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/* -------------------------------------------------------------------------- */
/*  Money formatting                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Kobo -> `₦65,000`. Part-kobo amounts keep their decimals.
 *
 * This duplicates `formatNaira()` from `src/lib/payments/paystack.ts`, and the
 * duplication is deliberate: that module is marked `server-only` because it
 * reads the Paystack secret key, so importing it into the withdrawal form
 * would fail the build. Six lines of `Intl` is a better answer than either
 * splitting the payments module or shipping a server module to the browser.
 */
export function formatKobo(subunit: number): string {
  const naira = subunit / 100;
  const hasKobo = subunit % 100 !== 0;

  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: hasKobo ? 2 : 0,
    maximumFractionDigits: hasKobo ? 2 : 0,
  }).format(naira);
}

/** Naira -> integer kobo. Rejects sub-kobo precision rather than rounding it. */
export function nairaToKobo(naira: number): number {
  if (!Number.isFinite(naira) || naira <= 0) {
    throw new RangeError(`Amount must be a positive number, received ${naira}`);
  }
  const kobo = Math.round(naira * 100);
  if (Math.abs(naira * 100 - kobo) > 1e-6) {
    throw new RangeError(`Amount ${naira} has sub-kobo precision`);
  }
  return kobo;
}

/* -------------------------------------------------------------------------- */
/*  Instalment stages                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Human label for a payment's milestone, for a commission row.
 *
 * The vocabulary is `payments.milestone`, owned by `src/lib/payments/options.ts`
 * and published on /pricing as 50% / 30% / 20%. The labels are shortened here
 * because that module's are written for a dropdown on the checkout form
 * ("Deposit — 50% to begin") and a table column needs one word.
 *
 * Falls back to the raw value rather than to "Unknown": a milestone added to
 * the checkout later should show up as itself in a commission list, not
 * disappear behind a placeholder.
 */
export function milestoneLabelSafe(milestone: string | null | undefined): string {
  if (!milestone) return "Payment";

  const labels: Record<string, string> = {
    deposit: "Deposit (50%)",
    draft: "Draft (30%)",
    final: "Final (20%)",
    full: "Full payment",
    part: "Part payment",
  };

  return labels[milestone] ?? milestone;
}

/* -------------------------------------------------------------------------- */
/*  Referral links                                                           */
/* -------------------------------------------------------------------------- */

/**
 * The shape of a referral code: `ALT` plus four characters from an alphabet
 * with no `0`/`O` or `1`/`I`, because these get read aloud and handwritten.
 *
 * Validated with this regex everywhere a code arrives from outside, so a
 * malformed `?ref=` never reaches a database query at all.
 */
export const REFERRAL_CODE_PATTERN = /^ALT[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/;

/** `ENQ-` plus six characters from the same alphabet. */
export const ENQUIRY_REF_PATTERN = /^ENQ-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/;

/** The public referral URL for a code. `origin` must carry no trailing slash. */
export function referralLink(origin: string, code: string): string {
  return `${origin}/?ref=${code}`;
}

/** The short form, for a bio or a printed flyer. */
export function shortReferralLink(origin: string, code: string): string {
  return `${origin}/r/${code}`;
}

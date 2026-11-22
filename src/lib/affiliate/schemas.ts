import { z } from "zod";

import {
  MAX_WITHDRAWAL_SUBUNIT,
  MIN_WITHDRAWAL_SUBUNIT,
  NIGERIAN_ACCOUNT_NUMBER_LENGTH,
  OFFLINE_METHODS,
} from "./constants";

/**
 * Validation shared by the affiliate forms and the routes behind them.
 * ----------------------------------------------------------------------------
 * The same object validates both sides, exactly as `src/lib/payments/options.ts`
 * does for checkout. A client-only rule is a suggestion; the server re-parses
 * every field on every request, so a hand-crafted POST gets the same answer a
 * tampered form would.
 *
 * No `server-only` marker — these are rules, not secrets.
 */

/* -------------------------------------------------------------------------- */
/*  Primitives                                                               */
/* -------------------------------------------------------------------------- */

const email = z
  .string()
  .trim()
  .min(1, "Your email address is required")
  .max(255, "That email address is too long")
  .email("Enter a valid email address")
  // Stored and compared lowercase so `Ada@x.com` and `ada@x.com` are one
  // person — which matters because the email is a fallback attribution key.
  .transform((v) => v.toLowerCase());

const name = z
  .string()
  .trim()
  .min(2, "Enter your full name")
  .max(255, "That name is too long");

/**
 * Nigerian mobile numbers, accepted in the three forms people actually type:
 * `08012345678`, `+2348012345678`, `2348012345678`.
 *
 * Spaces, dashes and brackets are stripped before validating rather than
 * rejected, because a number copied out of a contacts app routinely carries
 * them and bouncing it teaches the user nothing.
 */
const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s\-().]/g, ""))
  .refine((v) => /^(?:\+?234|0)[789]\d{9}$/.test(v), {
    message: "Enter a Nigerian phone number, e.g. 08012345678",
  });

/**
 * Minimum ten characters, matching `scripts/create-staff.mjs` for staff.
 *
 * No composition rules (one capital, one symbol, …) on purpose: they push
 * people towards `Password1!` and are weaker in practice than length. An
 * affiliate account can request money, so length is where the budget goes.
 */
const password = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(200, "That password is too long");

/* -------------------------------------------------------------------------- */
/*  Registration                                                             */
/* -------------------------------------------------------------------------- */

export const affiliateRegisterSchema = z
  .object({
    name,
    email,
    phone,
    password,
    confirmPassword: z.string(),
    audience: z
      .string()
      .trim()
      .min(20, "Tell us a little more — at least a sentence or two")
      .max(2000, "Please keep this under 2,000 characters"),
    promotionPlan: z
      .string()
      .trim()
      .min(20, "Tell us a little more — at least a sentence or two")
      .max(2000, "Please keep this under 2,000 characters"),
    website: z
      .string()
      .trim()
      .max(500, "That link is too long")
      .optional()
      .or(z.literal("")),
    /**
     * Acceptance is a hard requirement, not a default-checked box. The
     * programme forbids promoting the service as ghostwriting, and the
     * timestamp recorded against this is what makes that enforceable.
     */
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: "Please accept the affiliate programme terms" }),
    }),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: "Both passwords must match",
    path: ["confirmPassword"],
  });

export type AffiliateRegisterInput = z.input<typeof affiliateRegisterSchema>;
export type AffiliateRegister = z.output<typeof affiliateRegisterSchema>;

/* -------------------------------------------------------------------------- */
/*  Login                                                                    */
/* -------------------------------------------------------------------------- */

export const affiliateLoginSchema = z.object({
  email,
  // Length is NOT validated on login. A "too short" error on a sign-in form
  // tells an attacker their guess was rejected by the form rather than by the
  // credential check, and tells a legitimate user with an old password nothing
  // useful either.
  password: z.string().min(1, "Enter your password"),
});

export type AffiliateLogin = z.output<typeof affiliateLoginSchema>;

/* -------------------------------------------------------------------------- */
/*  Bank details                                                             */
/* -------------------------------------------------------------------------- */

export const bankDetailsSchema = z.object({
  bankName: z
    .string()
    .trim()
    .min(2, "Enter your bank name")
    .max(255, "That bank name is too long"),
  bankAccountName: z
    .string()
    .trim()
    .min(2, "Enter the account name")
    .max(255, "That account name is too long"),
  /**
   * Exactly ten digits. Every NUBAN account number in Nigeria is ten digits,
   * so a nine- or eleven-digit entry is a typo — and a typo here sends money
   * to a stranger, irreversibly.
   */
  bankAccountNumber: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s/g, ""))
    .refine((v) => new RegExp(`^\\d{${NIGERIAN_ACCOUNT_NUMBER_LENGTH}}$`).test(v), {
      message: `Enter the ${NIGERIAN_ACCOUNT_NUMBER_LENGTH}-digit account number`,
    }),
});

export type BankDetails = z.output<typeof bankDetailsSchema>;

/* -------------------------------------------------------------------------- */
/*  Withdrawal request                                                       */
/* -------------------------------------------------------------------------- */

/**
 * The amount arrives as a string from a form input and is validated in NAIRA,
 * then converted to kobo at the boundary — the same two-step the checkout form
 * uses, so there is one conversion site rather than one per caller.
 */
export const withdrawalRequestSchema = z.object({
  amount: z
    .union([z.string(), z.number()])
    .transform((v) => (typeof v === "number" ? v : Number(v.replace(/[,\s₦]/g, ""))))
    .refine((v) => Number.isFinite(v) && v > 0, { message: "Enter an amount" })
    .refine((v) => Math.round(v * 100) >= MIN_WITHDRAWAL_SUBUNIT, {
      message: `The minimum withdrawal is ₦${(MIN_WITHDRAWAL_SUBUNIT / 100).toLocaleString("en-NG")}`,
    })
    .refine((v) => Math.round(v * 100) <= MAX_WITHDRAWAL_SUBUNIT, {
      message: "That amount looks like a typo — please contact us instead",
    }),
});

/**
 * Two types, because the schema TRANSFORMS.
 *
 * The form's fields hold the INPUT shape (an amount typed as a string) while
 * the submit handler receives the validated OUTPUT shape (a number). Giving
 * `useForm` both — as `useForm<Input, unknown, Output>` — is what the existing
 * `PaymentForm` does for exactly the same reason, and skipping it produces a
 * resolver type mismatch rather than anything that explains itself.
 */
export type WithdrawalRequestInput = z.input<typeof withdrawalRequestSchema>;
export type WithdrawalRequest = z.output<typeof withdrawalRequestSchema>;

/* -------------------------------------------------------------------------- */
/*  Enquiry beacon                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Posted when a referred visitor opens WhatsApp. Carries no identity: the
 * attribution comes from the HTTP-only cookie on the request, never from the
 * body, so this payload cannot be used to claim a referral.
 */
export const enquiryBeaconSchema = z.object({
  channel: z.enum(["whatsapp", "contact", "booking", "payment"]),
  topic: z.string().trim().max(120).optional(),
});

/* -------------------------------------------------------------------------- */
/*  Admin: offline payment                                                   */
/* -------------------------------------------------------------------------- */

const offlineMethodValues = OFFLINE_METHODS.map((m) => m.value) as [string, ...string[]];

/**
 * An offline payment recorded by staff. Note what is NOT here: a status. A
 * recorded payment is always `pending` until a separate admin action verifies
 * it, so there is no field a single form submission could use to mark money
 * received and earn a commission in one step.
 */
export const offlinePaymentSchema = z.object({
  customerName: name,
  customerEmail: email,
  customerPhone: z.string().trim().max(50).optional().or(z.literal("")),
  service: z.string().trim().min(2, "What is this payment for?").max(255),
  milestone: z.enum(["deposit", "draft", "final", "full", "part"]),
  amount: z
    .union([z.string(), z.number()])
    .transform((v) => (typeof v === "number" ? v : Number(v.replace(/[,\s₦]/g, ""))))
    .refine((v) => Number.isFinite(v) && v > 0, { message: "Enter the amount received" })
    .refine((v) => Math.round(v * 100) <= 500_000_000, {
      message: "That amount looks like a typo",
    }),
  offlineMethod: z.enum(offlineMethodValues),
  evidenceRef: z.string().trim().max(255).optional().or(z.literal("")),
  /**
   * The enquiry reference from the WhatsApp conversation, if there was one.
   * Treated as a LOOKUP KEY and nothing more — the server resolves it to an
   * attribution and takes the affiliate from that row, so typing a reference
   * cannot credit an affiliate who was never attributed the lead.
   */
  enquiryRef: z.string().trim().max(32).optional().or(z.literal("")),
  note: z.string().trim().max(2000).optional().or(z.literal("")),
});

export type OfflinePaymentInput = z.input<typeof offlinePaymentSchema>;

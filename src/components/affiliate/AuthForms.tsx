"use client";

import { useState, type ComponentPropsWithRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";

import { FieldError, SubmitError, SubmitLabel } from "@/components/motion/FormMotion";
import {
  affiliateLoginSchema,
  affiliateRegisterSchema,
  type AffiliateRegisterInput,
} from "@/lib/affiliate/schemas";
import { cn } from "@/lib/utils";

/**
 * Affiliate sign-in and registration.
 * ----------------------------------------------------------------------------
 * Built on the same stack as the existing payment and contact forms —
 * react-hook-form with a zodResolver over the SAME schema the API route
 * parses, and the project's own `FieldError` / `SubmitError` / `SubmitLabel`
 * motion components. No new form library, and the validation rules exist once.
 *
 * Both forms read server-returned `fieldErrors` back onto their inputs, which
 * is what makes "this email is already registered" appear under the email
 * field rather than as a banner above an apparently valid form.
 */

/** Matches /contact, /book and /pay field for field. */
const fieldBase =
  "w-full px-4 py-3 bg-canvas border rounded-xl text-sm text-ink-950 placeholder-ink-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500/50 transition-[border-color,box-shadow,background-color] duration-200";

const labelBase = "mb-1.5 block text-sm font-medium text-ink-800";

/**
 * Password field with a reveal toggle.
 *
 * A mistyped password is the commonest reason a sign-in is abandoned, and it
 * is far likelier on a phone keyboard, so both forms let the value be read
 * back. The toggle is a real button: labelled for screen readers, reachable by
 * keyboard, and 48px wide so it clears the touch-target minimum. Visibility is
 * local state, never persisted, and the field always mounts hidden.
 */
function PasswordInput({
  className,
  invalid,
  ...props
}: ComponentPropsWithRef<"input"> & { invalid?: boolean }) {
  const [visible, setVisible] = useState(false);
  const label = visible ? "Hide password" : "Show password";

  return (
    <div className="relative">
      <input
        {...props}
        type={visible ? "text" : "password"}
        className={cn(
          fieldBase,
          "pr-12",
          invalid ? "border-red-400" : "border-ink-200",
          className,
        )}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={label}
        aria-pressed={visible}
        title={label}
        className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-ink-500 transition-colors duration-200 hover:text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
      >
        {visible ? (
          <EyeOff className="h-[18px] w-[18px]" aria-hidden />
        ) : (
          <Eye className="h-[18px] w-[18px]" aria-hidden />
        )}
      </button>
    </div>
  );
}

/* ========================================================================== */
/*  Sign in                                                                   */
/* ========================================================================== */

export function AffiliateLoginForm() {
  const router = useRouter();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ email: string; password: string }>({
    resolver: zodResolver(affiliateLoginSchema),
  });

  const onSubmit = async (data: { email: string; password: string }) => {
    setSubmitError(null);

    try {
      const res = await fetch("/api/affiliate/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      const payload = (await res.json().catch(() => null)) as
        | { success?: boolean; error?: string }
        | null;

      if (!res.ok || !payload?.success) {
        setSubmitError(payload?.error ?? "We could not sign you in. Please try again.");
        return;
      }

      /**
       * `router.refresh()` before `push`.
       *
       * The dashboard is a Server Component behind a session cookie that was
       * only just set. Without the refresh, Next can serve the client-side
       * router cache entry from before the login and render the signed-out
       * state for a beat. Refreshing invalidates that cache first.
       */
      router.refresh();
      router.push("/affiliate/dashboard");
    } catch {
      setSubmitError("Check your connection and try again.");
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <div>
        <label htmlFor="login-email" className={labelBase}>
          Email address
        </label>
        <input
          id="login-email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          aria-invalid={!!errors.email}
          aria-describedby={errors.email ? "login-email-error" : undefined}
          className={cn(fieldBase, errors.email ? "border-red-400" : "border-ink-200")}
          {...register("email")}
        />
        <div id="login-email-error">
          <FieldError message={errors.email?.message} />
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-baseline justify-between">
          <label htmlFor="login-password" className="text-sm font-medium text-ink-800">
            Password
          </label>
        </div>
        <PasswordInput
          id="login-password"
          autoComplete="current-password"
          aria-invalid={!!errors.password}
          invalid={!!errors.password}
          {...register("password")}
        />
        <FieldError message={errors.password?.message} />
      </div>

      <SubmitError show={!!submitError}>
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{submitError}</span>
      </SubmitError>

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-5 py-3.5 text-sm font-semibold text-on-brand shadow-layered-brand transition-transform active:scale-[0.99] disabled:opacity-70"
      >
        <SubmitLabel
          pending={isSubmitting}
          idle="Sign in"
          busy={
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Signing in…
            </>
          }
        />
      </button>

      <p className="text-center text-sm text-ink-600">
        Not an affiliate yet?{" "}
        <Link href="/affiliate/register" className="font-medium text-brand-500 hover:underline">
          Apply to join
        </Link>
      </p>
    </form>
  );
}

/* ========================================================================== */
/*  Register                                                                  */
/* ========================================================================== */

export function AffiliateRegisterForm() {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [done, setDone] = useState<{
    referralCode?: string;
    message: string;
    /** What the automated screen decided, so this panel can say so. */
    status: "approved" | "pending";
  } | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<AffiliateRegisterInput>({
    resolver: zodResolver(affiliateRegisterSchema),
  });

  const onSubmit = async (data: AffiliateRegisterInput) => {
    setSubmitError(null);

    try {
      const res = await fetch("/api/affiliate/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      const payload = (await res.json().catch(() => null)) as
        | {
            success?: boolean;
            referralCode?: string;
            message?: string;
            status?: "approved" | "pending";
            error?: string;
            fieldErrors?: Record<string, string>;
          }
        | null;

      if (!res.ok || !payload?.success) {
        // Attach server-side field errors to their inputs rather than
        // summarising them, so the applicant can see which value to change.
        if (payload?.fieldErrors) {
          for (const [field, message] of Object.entries(payload.fieldErrors)) {
            setError(field as keyof AffiliateRegisterInput, { type: "server", message });
          }
        }
        setSubmitError(payload?.error ?? "We could not complete your application.");
        return;
      }

      setDone({
        referralCode: payload.referralCode,
        message: payload.message ?? "Application received.",
        status: payload.status === "approved" ? "approved" : "pending",
      });
    } catch {
      setSubmitError("Check your connection and try again.");
    }
  };

  /**
   * The success state REPLACES the form rather than appearing above it.
   *
   * Leaving a filled-in form on screen after a successful submission invites a
   * second submission, which here would be a duplicate application rejected by
   * the unique email constraint — a confusing error for someone who has just
   * succeeded.
   */
  if (done) {
    const approved = done.status === "approved";

    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
        <CheckCircle2 className="mx-auto mb-3 h-8 w-8 text-emerald-700" aria-hidden />
        <h2 className="font-display text-lg font-bold text-emerald-900">
          {approved ? "You’re in" : "Application received"}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-emerald-800">
          {done.message}
        </p>

        {done.referralCode ? (
          <div className="mt-5 rounded-xl border border-emerald-200 bg-white/70 p-4">
            <p className="text-xs font-medium uppercase tracking-[0.1em] text-emerald-700">
              Your referral code
            </p>
            <p className="mt-1 font-mono text-xl font-bold text-emerald-900">
              {done.referralCode}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-emerald-800">
              {approved
                ? "This code is live. Every link built from it is tracking referrals now."
                : "It starts tracking once the account is approved. Sharing it before then will not record referrals."}
            </p>
          </div>
        ) : null}

        <Link
          href="/affiliate/login"
          className="mt-5 inline-flex rounded-xl border border-emerald-300 bg-white/70 px-4 py-2.5 text-sm font-semibold text-emerald-900 transition-colors hover:bg-white"
        >
          {approved ? "Sign in to your dashboard" : "Go to sign in"}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="reg-name" className={labelBase}>
            Full name
          </label>
          <input
            id="reg-name"
            autoComplete="name"
            placeholder="Ada Obi"
            aria-invalid={!!errors.name}
            className={cn(fieldBase, errors.name ? "border-red-400" : "border-ink-200")}
            {...register("name")}
          />
          <FieldError message={errors.name?.message} />
        </div>

        <div>
          <label htmlFor="reg-phone" className={labelBase}>
            Phone number
          </label>
          <input
            id="reg-phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            placeholder="08012345678"
            aria-invalid={!!errors.phone}
            className={cn(fieldBase, errors.phone ? "border-red-400" : "border-ink-200")}
            {...register("phone")}
          />
          <FieldError message={errors.phone?.message} />
        </div>
      </div>

      <div>
        <label htmlFor="reg-email" className={labelBase}>
          Email address
        </label>
        <input
          id="reg-email"
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          aria-invalid={!!errors.email}
          className={cn(fieldBase, errors.email ? "border-red-400" : "border-ink-200")}
          {...register("email")}
        />
        <FieldError message={errors.email?.message} />
        <p className="mt-1.5 text-xs text-ink-500">
          Use an address you check — approvals and payout notices go here.
        </p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="reg-password" className={labelBase}>
            Password
          </label>
          <PasswordInput
            id="reg-password"
            autoComplete="new-password"
            aria-invalid={!!errors.password}
            aria-describedby="reg-password-hint"
            invalid={!!errors.password}
            {...register("password")}
          />
          <FieldError message={errors.password?.message} />
          <p id="reg-password-hint" className="mt-1.5 text-xs text-ink-500">
            At least 10 characters.
          </p>
        </div>

        <div>
          <label htmlFor="reg-confirm" className={labelBase}>
            Confirm password
          </label>
          <PasswordInput
            id="reg-confirm"
            autoComplete="new-password"
            aria-invalid={!!errors.confirmPassword}
            invalid={!!errors.confirmPassword}
            {...register("confirmPassword")}
          />
          <FieldError message={errors.confirmPassword?.message} />
        </div>
      </div>

      <div>
        <label htmlFor="reg-audience" className={labelBase}>
          Who will you be referring?
        </label>
        <textarea
          id="reg-audience"
          rows={3}
          placeholder="e.g. final-year students in my faculty, a WhatsApp group of 400 postgraduate researchers, my Instagram following of undergraduates"
          aria-invalid={!!errors.audience}
          className={cn(
            fieldBase,
            "resize-y",
            errors.audience ? "border-red-400" : "border-ink-200",
          )}
          {...register("audience")}
        />
        <FieldError message={errors.audience?.message} />
      </div>

      <div>
        <label htmlFor="reg-plan" className={labelBase}>
          How will you promote Altivance?
        </label>
        <textarea
          id="reg-plan"
          rows={3}
          placeholder="e.g. sharing my link in study groups, a post about research methodology support, word of mouth on campus"
          aria-invalid={!!errors.promotionPlan}
          className={cn(
            fieldBase,
            "resize-y",
            errors.promotionPlan ? "border-red-400" : "border-ink-200",
          )}
          {...register("promotionPlan")}
        />
        <FieldError message={errors.promotionPlan?.message} />
      </div>

      <div>
        <label htmlFor="reg-website" className={labelBase}>
          Website or social profile <span className="font-normal text-ink-500">(optional)</span>
        </label>
        <input
          id="reg-website"
          placeholder="instagram.com/yourhandle"
          className={cn(fieldBase, "border-ink-200")}
          {...register("website")}
        />
        <FieldError message={errors.website?.message} />
      </div>

      {/*
        The compliance gate. Unchecked by default and required by the schema —
        `z.literal(true)` — because the programme's whole legitimacy rests on
        affiliates marketing this honestly and within the rules, and a
        pre-ticked box is not agreement. The commitments listed here mirror
        clause 3 of the terms (prohibited marketing practices).
      */}
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-amber-400 text-brand-500 focus:ring-2 focus:ring-brand-500/30"
            {...register("acceptTerms")}
          />
          <span className="text-sm leading-relaxed text-amber-900">
            I have read the{" "}
            <Link
              href="/affiliate-program/terms"
              target="_blank"
              className="font-semibold underline"
            >
              affiliate programme terms
            </Link>
            . I will describe Altivance accurately and promote it only through
            honest, permitted channels. I will <strong>never</strong> promise
            results or prices you have not published, bid on your brand name in
            paid search, list you on coupon sites, use bots or incentivised
            clicks, send unsolicited bulk messages, present myself as Altivance,
            or refer myself.
          </span>
        </label>
        <FieldError message={errors.acceptTerms?.message} />
      </div>

      <SubmitError show={!!submitError}>
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{submitError}</span>
      </SubmitError>

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-5 py-3.5 text-sm font-semibold text-on-brand shadow-layered-brand transition-transform active:scale-[0.99] disabled:opacity-70"
      >
        <SubmitLabel
          pending={isSubmitting}
          idle="Submit application"
          busy={
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Submitting…
            </>
          }
        />
      </button>

      <p className="flex items-start gap-2 text-xs leading-relaxed text-ink-500">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        Most applications are approved automatically, within minutes. A few need
        a person to look at them. Either way your referral link starts tracking
        only once the account is approved.
      </p>
    </form>
  );
}

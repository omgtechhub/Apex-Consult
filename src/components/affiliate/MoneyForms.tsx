"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Banknote, Landmark, Loader2 } from "lucide-react";

import { FieldError, SubmitError, SubmitLabel } from "@/components/motion/FormMotion";
import {
  bankDetailsSchema,
  withdrawalRequestSchema,
  type WithdrawalRequest,
  type WithdrawalRequestInput,
} from "@/lib/affiliate/schemas";
import { formatKobo } from "@/lib/affiliate/constants";
import { cn } from "@/lib/utils";

const fieldBase =
  "w-full px-4 py-3 bg-canvas border rounded-xl text-sm text-ink-950 placeholder-ink-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500/50 transition-[border-color,box-shadow,background-color] duration-200";

const labelBase = "mb-1.5 block text-sm font-medium text-ink-800";

/* ========================================================================== */
/*  Bank details                                                              */
/* ========================================================================== */

/**
 * Where payouts go.
 *
 * Note what this form does NOT contain: an affiliate id. The server takes it
 * from the session, so there is no field a crafted request could use to point
 * someone else's payouts at a different account — the highest-value attack on
 * an affiliate programme, and the one worth designing the endpoint around.
 */
export function BankDetailsForm({
  defaults,
  locked,
}: {
  defaults: { bankName: string; bankAccountName: string; bankAccountNumber: string };
  /** True while a withdrawal is open — details cannot change mid-payout. */
  locked?: boolean;
}) {
  const router = useRouter();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    resolver: zodResolver(bankDetailsSchema),
    defaultValues: defaults,
  });

  const onSubmit = async (data: {
    bankName: string;
    bankAccountName: string;
    bankAccountNumber: string;
  }) => {
    setSubmitError(null);
    setSaved(false);

    try {
      const res = await fetch("/api/affiliate/bank", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      const payload = (await res.json().catch(() => null)) as
        | { success?: boolean; error?: string; fieldErrors?: Record<string, string> }
        | null;

      if (!res.ok || !payload?.success) {
        if (payload?.fieldErrors) {
          for (const [field, message] of Object.entries(payload.fieldErrors)) {
            setError(field as "bankName" | "bankAccountName" | "bankAccountNumber", {
              type: "server",
              message,
            });
          }
        }
        setSubmitError(payload?.error ?? "We could not save your bank details.");
        return;
      }

      setSaved(true);
      // Re-renders the server component so the withdrawal form's own
      // "add your bank details first" state clears immediately.
      router.refresh();
    } catch {
      setSubmitError("Check your connection and try again.");
    }
  };

  if (locked) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
        <p className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            You have a withdrawal awaiting payment, so your bank details are
            locked until it is settled. This protects a payout that an
            administrator may already be processing against these details.
          </span>
        </p>
        <dl className="mt-4 space-y-1 text-xs text-amber-900">
          <div className="flex gap-2">
            <dt className="font-semibold">Bank</dt>
            <dd>{defaults.bankName || "—"}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="font-semibold">Account</dt>
            <dd>
              {defaults.bankAccountName || "—"}
              {defaults.bankAccountNumber ? ` · ${defaults.bankAccountNumber}` : ""}
            </dd>
          </div>
        </dl>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <div>
        <label htmlFor="bank-name" className={labelBase}>
          Bank name
        </label>
        <input
          id="bank-name"
          placeholder="e.g. Guaranty Trust Bank"
          autoComplete="off"
          aria-invalid={!!errors.bankName}
          className={cn(fieldBase, errors.bankName ? "border-red-400" : "border-ink-200")}
          {...register("bankName")}
        />
        <FieldError message={errors.bankName?.message} />
      </div>

      <div>
        <label htmlFor="bank-account-name" className={labelBase}>
          Account name
        </label>
        <input
          id="bank-account-name"
          placeholder="As it appears on your bank statement"
          autoComplete="off"
          aria-invalid={!!errors.bankAccountName}
          className={cn(fieldBase, errors.bankAccountName ? "border-red-400" : "border-ink-200")}
          {...register("bankAccountName")}
        />
        <FieldError message={errors.bankAccountName?.message} />
      </div>

      <div>
        <label htmlFor="bank-account-number" className={labelBase}>
          Account number
        </label>
        <input
          id="bank-account-number"
          // `inputMode="numeric"` brings up a number pad on a phone without
          // the spinner and locale quirks of `type="number"`.
          inputMode="numeric"
          autoComplete="off"
          maxLength={10}
          placeholder="10 digits"
          aria-invalid={!!errors.bankAccountNumber}
          aria-describedby="bank-account-number-hint"
          className={cn(
            fieldBase,
            "font-mono tracking-wider",
            errors.bankAccountNumber ? "border-red-400" : "border-ink-200",
          )}
          {...register("bankAccountNumber")}
        />
        <FieldError message={errors.bankAccountNumber?.message} />
        <p id="bank-account-number-hint" className="mt-1.5 text-xs text-ink-500">
          Check this carefully — a transfer to a wrong account number cannot be
          reversed.
        </p>
      </div>

      <SubmitError show={!!submitError}>
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{submitError}</span>
      </SubmitError>

      {saved && !isDirty ? (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          Bank details saved.
        </p>
      ) : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-5 py-3 text-sm font-semibold text-on-brand shadow-layered-brand transition-transform active:scale-[0.99] disabled:opacity-70 sm:w-auto"
      >
        <SubmitLabel
          pending={isSubmitting}
          idle={
            <>
              <Landmark className="h-4 w-4" aria-hidden /> Save bank details
            </>
          }
          busy={
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Saving…
            </>
          }
        />
      </button>
    </form>
  );
}

/* ========================================================================== */
/*  Withdrawal request                                                        */
/* ========================================================================== */

export function WithdrawalForm({
  availableSubunit,
  minimumSubunit,
  hasBankDetails,
  hasOpenRequest,
}: {
  availableSubunit: number;
  minimumSubunit: number;
  hasBankDetails: boolean;
  hasOpenRequest: boolean;
}) {
  const router = useRouter();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isSubmitting },
    // Three generics, because the schema transforms: the field holds the INPUT
    // shape (an amount as a typed string) while `onSubmit` receives the
    // validated OUTPUT shape (a number). Same arrangement as `PaymentForm`.
  } = useForm<WithdrawalRequestInput, unknown, WithdrawalRequest>({
    resolver: zodResolver(withdrawalRequestSchema),
    defaultValues: { amount: "" },
  });

  const onSubmit = async (data: WithdrawalRequest) => {
    setSubmitError(null);
    setSuccess(null);

    try {
      const res = await fetch("/api/affiliate/withdrawals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      const payload = (await res.json().catch(() => null)) as
        | {
            success?: boolean;
            message?: string;
            error?: string;
            fieldErrors?: Record<string, string>;
          }
        | null;

      if (!res.ok || !payload?.success) {
        if (payload?.fieldErrors?.amount) {
          setError("amount", { type: "server", message: payload.fieldErrors.amount });
        }
        setSubmitError(payload?.error ?? "We could not submit your request.");
        return;
      }

      setSuccess(payload.message ?? "Request submitted.");
      setValue("amount", "");
      // Refresh so the balance tiles and the history table reflect the hold
      // that has just been placed on the ledger.
      router.refresh();
    } catch {
      setSubmitError("Check your connection and try again.");
    }
  };

  /* ---- The three states in which the form is not usable ------------------ */

  if (hasOpenRequest) {
    return (
      <div className="rounded-xl border border-ink-200 bg-canvas p-4 text-sm leading-relaxed text-ink-700">
        You have a withdrawal awaiting payment. You can request another once it
        has been settled — this keeps your payouts to one transfer at a time
        rather than several small ones.
      </div>
    );
  }

  if (!hasBankDetails) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
        <p className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            Add your bank account details above before requesting a withdrawal.
          </span>
        </p>
      </div>
    );
  }

  if (availableSubunit < minimumSubunit) {
    return (
      <div className="rounded-xl border border-ink-200 bg-canvas p-4 text-sm leading-relaxed text-ink-700">
        You need at least <strong>{formatKobo(minimumSubunit)}</strong> available
        to request a withdrawal. You currently have{" "}
        <strong className="tabular-nums">{formatKobo(availableSubunit)}</strong>.
        {/*
          Naming the reason explicitly. The commonest confusion on an affiliate
          dashboard is an affiliate counting pending commissions as
          withdrawable and concluding the balance is wrong.
        */}{" "}
        Commissions become available once an administrator has approved them.
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <div>
        <label htmlFor="withdraw-amount" className={labelBase}>
          Amount to withdraw
        </label>
        <div className="relative">
          <span
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm text-ink-500"
            aria-hidden
          >
            ₦
          </span>
          <input
            id="withdraw-amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            aria-invalid={!!errors.amount}
            aria-describedby="withdraw-amount-hint"
            className={cn(
              fieldBase,
              "pl-9 tabular-nums",
              errors.amount ? "border-red-400" : "border-ink-200",
            )}
            {...register("amount")}
          />
        </div>
        <FieldError message={errors.amount?.message} />
        <p id="withdraw-amount-hint" className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-ink-500">
          <span>
            Available: <strong className="tabular-nums">{formatKobo(availableSubunit)}</strong>
          </span>
          <span>
            Minimum: <strong className="tabular-nums">{formatKobo(minimumSubunit)}</strong>
          </span>
          <button
            type="button"
            onClick={() => setValue("amount", String(availableSubunit / 100), { shouldValidate: true })}
            className="font-medium text-brand-500 hover:underline"
          >
            Withdraw everything
          </button>
        </p>
      </div>

      <SubmitError show={!!submitError}>
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{submitError}</span>
      </SubmitError>

      {success ? (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {success}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-5 py-3 text-sm font-semibold text-on-brand shadow-layered-brand transition-transform active:scale-[0.99] disabled:opacity-70 sm:w-auto"
      >
        <SubmitLabel
          pending={isSubmitting}
          idle={
            <>
              <Banknote className="h-4 w-4" aria-hidden /> Request withdrawal
            </>
          }
          busy={
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Submitting…
            </>
          }
        />
      </button>

      <p className="text-xs leading-relaxed text-ink-500">
        Payouts are sent by bank transfer after an administrator approves the
        request, usually within three working days. The amount is held against
        your balance as soon as you submit.
      </p>
    </form>
  );
}

/* ========================================================================== */
/*  Cancel a pending request                                                  */
/* ========================================================================== */

export function CancelWithdrawalButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cancel = async () => {
    setBusy(true);
    setError(null);

    try {
      const res = await fetch("/api/affiliate/withdrawals", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });

      const payload = (await res.json().catch(() => null)) as { error?: string } | null;

      if (!res.ok) {
        setError(payload?.error ?? "Could not cancel that request.");
        return;
      }

      router.refresh();
    } catch {
      setError("Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={cancel}
        disabled={busy}
        className="rounded-lg border border-ink-200 px-2.5 py-1 text-xs font-medium text-ink-600 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-60"
      >
        {busy ? "Cancelling…" : "Cancel"}
      </button>
      {error ? <span className="text-xs text-red-700">{error}</span> : null}
    </span>
  );
}

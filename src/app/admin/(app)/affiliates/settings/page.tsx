import Link from "next/link";
import { revalidatePath } from "next/cache";
import { AlertTriangle, ArrowLeft, Check } from "lucide-react";

import { getStaffUser, can } from "@/lib/auth";
import { getAffiliateSettings, setAffiliateSetting } from "@/lib/affiliate/settings";
import { hasExplicitCookieSecret } from "@/lib/affiliate/secret";
import { isPaystackConfigured, isLiveMode } from "@/lib/payments/paystack";
import {
  AUTO_APPROVE_MAX_HOLD_SECONDS,
  MAX_COMMISSION_BPS,
  MIN_COMMISSION_BPS,
  formatBps,
  formatKobo,
} from "@/lib/affiliate/constants";
import { Card, NotPermitted, Section } from "@/components/affiliate/Primitives";

export const metadata = { title: "Programme settings" };
export const dynamic = "force-dynamic";

/**
 * `/admin/affiliates/settings` — the programme knobs, plus a configuration
 * health check.
 * ----------------------------------------------------------------------------
 * The health panel at the bottom exists because every one of the things it
 * checks fails SILENTLY. A missing `AFFILIATE_COOKIE_SECRET` does not break
 * anything today; it means referral cookies are invalidated the next time the
 * database URL changes, and the symptom is "referrals stopped being tracked"
 * weeks later with nothing in any log. Test-mode Paystack keys mean no real
 * commission can ever be earned. These need a screen that states them.
 */
export default async function AdminAffiliateSettingsPage() {
  const user = await getStaffUser();
  if (!can(user, "manage-affiliates")) return <NotPermitted what="Programme settings" />;

  const settings = await getAffiliateSettings();

  /**
   * Save the programme settings.
   *
   * Each value is validated and clamped HERE, before it is written, because
   * these are multipliers and thresholds applied to every future payment. A
   * rate typed as `100` meaning "100%" rather than basis points would pay out
   * the entire value of every referred sale.
   */
  async function save(formData: FormData) {
    "use server";

    const actor = await getStaffUser();
    if (!can(actor, "manage-affiliates")) throw new Error("Not permitted");

    const percent = Number(String(formData.get("defaultPercent") || ""));
    if (!Number.isFinite(percent)) throw new Error("Enter a commission percentage");

    const bps = Math.round(percent * 100);
    if (bps < MIN_COMMISSION_BPS || bps > MAX_COMMISSION_BPS) {
      throw new Error(
        `The commission rate must be between ${MIN_COMMISSION_BPS / 100}% and ${MAX_COMMISSION_BPS / 100}%`,
      );
    }

    const minimumNaira = Number(String(formData.get("minimumNaira") || ""));
    if (!Number.isFinite(minimumNaira) || minimumNaira < 100 || minimumNaira > 1_000_000) {
      throw new Error("The minimum withdrawal must be between ₦100 and ₦1,000,000");
    }

    const days = Number(String(formData.get("attributionDays") || ""));
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      throw new Error("The attribution window must be between 1 and 365 days");
    }

    const autoApprove = formData.get("autoApprove") === "on";
    const autoApproveAffiliates = formData.get("autoApproveAffiliates") === "on";

    /**
     * The hold window, in seconds, clamped to the five-minute ceiling.
     *
     * Clamped rather than rejected: the ceiling is a promise made to
     * applicants on the sign-up page, not a validation rule the admin needs to
     * be taught. A larger figure is quietly reduced to the longest wait the
     * programme is allowed to impose, and the field's help text says so.
     */
    const holdRaw = Number(String(formData.get("autoApproveHold") || "0"));
    if (!Number.isFinite(holdRaw) || holdRaw < 0) {
      throw new Error("The approval hold must be zero or more seconds");
    }
    const hold = Math.min(Math.round(holdRaw), AUTO_APPROVE_MAX_HOLD_SECONDS);

    await Promise.all([
      setAffiliateSetting("default_commission_bps", String(bps), actor!.id),
      setAffiliateSetting("min_withdrawal_subunit", String(Math.round(minimumNaira * 100)), actor!.id),
      setAffiliateSetting("attribution_days", String(days), actor!.id),
      setAffiliateSetting("auto_approve_commissions", autoApprove ? "true" : "false", actor!.id),
      setAffiliateSetting(
        "auto_approve_affiliates",
        autoApproveAffiliates ? "true" : "false",
        actor!.id,
      ),
      setAffiliateSetting("auto_approve_hold_seconds", String(hold), actor!.id),
    ]);

    revalidatePath("/admin/affiliates/settings");
    revalidatePath("/admin/affiliates");
    revalidatePath("/affiliate-program");
  }

  const fieldBase =
    "w-full rounded-xl border border-ink-200 bg-canvas px-3 py-2.5 text-sm tabular-nums text-ink-950 focus:border-brand-500/50 focus:outline-none focus:ring-2 focus:ring-brand-500/30";
  const labelBase = "mb-1.5 block text-sm font-medium text-ink-800";

  const paystackReady = isPaystackConfigured();
  const live = isLiveMode();
  const secretSet = hasExplicitCookieSecret();

  return (
    <div>
      <Link
        href="/admin/affiliates"
        className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-600 transition-colors hover:text-brand-500"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Affiliates
      </Link>

      <header className="mb-8">
        <h1 className="font-display text-3xl font-black text-ink-950">
          Programme settings
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-600">
          These apply to the whole programme. An individual affiliate can be
          given their own rate on their detail page, which overrides the default
          below.
        </p>
      </header>

      <Section title="Rates and limits">
        <Card>
          <form action={save} className="grid gap-5 sm:grid-cols-2">
            <div>
              <label htmlFor="defaultPercent" className={labelBase}>
                Default commission rate (%)
              </label>
              <input
                id="defaultPercent"
                name="defaultPercent"
                inputMode="decimal"
                required
                defaultValue={String(settings.defaultCommissionBps / 100)}
                className={fieldBase}
              />
              <p className="mt-1.5 text-xs leading-relaxed text-ink-500">
                Currently {formatBps(settings.defaultCommissionBps)}. Applies to
                every affiliate without a bespoke rate.{" "}
                <strong>Existing commissions are not affected</strong> — each
                one keeps the rate it was calculated at.
              </p>
            </div>

            <div>
              <label htmlFor="minimumNaira" className={labelBase}>
                Minimum withdrawal (₦)
              </label>
              <input
                id="minimumNaira"
                name="minimumNaira"
                inputMode="decimal"
                required
                defaultValue={String(settings.minWithdrawalSubunit / 100)}
                className={fieldBase}
              />
              <p className="mt-1.5 text-xs text-ink-500">
                Currently {formatKobo(settings.minWithdrawalSubunit)}. Published
                on the affiliate programme page automatically.
              </p>
            </div>

            <div>
              <label htmlFor="attributionDays" className={labelBase}>
                Attribution window (days)
              </label>
              <input
                id="attributionDays"
                name="attributionDays"
                inputMode="numeric"
                required
                defaultValue={String(settings.attributionDays)}
                className={fieldBase}
              />
              <p className="mt-1.5 text-xs leading-relaxed text-ink-500">
                How long a referral stays credited after a visit. Changing it
                affects new and refreshed attributions only; windows already
                running keep the length they were created with.
              </p>
            </div>

            {/* -- Application approval ------------------------------------ */}
            <div className="sm:col-span-2">
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <input
                  type="checkbox"
                  name="autoApproveAffiliates"
                  defaultChecked={settings.autoApproveAffiliates}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-emerald-400 text-brand-500 focus:ring-2 focus:ring-brand-500/30"
                />
                <span className="text-sm leading-relaxed text-emerald-900">
                  <strong>Approve applications automatically.</strong> An
                  application that passes every automated check is approved on
                  the spot. One that does not stays in the review queue with
                  the reasons written onto its admin note.
                  <span className="mt-1 block text-xs">
                    On is recommended. A referral link earns nothing until a
                    real payment clears a check that is still manual, so a
                    wrong approval here costs a dead link, while a slow one
                    costs an affiliate who never starts. The screen refers
                    anything describing promotion the terms forbid, a
                    disposable inbox, a duplicate phone number, a burst of
                    applications from one connection, or an application too
                    thin to assess.
                  </span>
                </span>
              </label>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="autoApproveHold" className={labelBase}>
                Hold before automatic approval (seconds)
              </label>
              <input
                id="autoApproveHold"
                name="autoApproveHold"
                inputMode="numeric"
                required
                defaultValue={String(settings.autoApproveHoldSeconds)}
                className={`${fieldBase} sm:max-w-[12rem]`}
              />
              <p className="mt-1.5 text-xs leading-relaxed text-ink-500">
                A cooling-off window on clean applications. <strong>0</strong>{" "}
                approves during sign-up, which is what the programme page
                promises. Anything higher gives you a window to intervene
                before a link goes live; the applicant sees a countdown and
                their page approves itself when it elapses. Capped at{" "}
                {AUTO_APPROVE_MAX_HOLD_SECONDS} seconds, because five minutes
                is the longest wait the sign-up page is allowed to imply.
              </p>
            </div>

            {/* -- Commission approval ------------------------------------- */}
            <div className="sm:col-span-2">
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                <input
                  type="checkbox"
                  name="autoApprove"
                  defaultChecked={settings.autoApproveCommissions}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-amber-400 text-brand-500 focus:ring-2 focus:ring-brand-500/30"
                />
                <span className="text-sm leading-relaxed text-amber-900">
                  <strong>Approve commissions automatically.</strong> New
                  commissions become withdrawable the moment their payment is
                  verified, with no review.
                  <span className="mt-1 block text-xs">
                    Off is recommended. The manual step is the only point at
                    which a self-referral through a second email address, or a
                    payment about to be refunded, can be caught before the money
                    is withdrawable.
                  </span>
                </span>
              </label>
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                className="rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-5 py-3 text-sm font-semibold text-on-brand shadow-layered-brand"
              >
                Save settings
              </button>
            </div>
          </form>
        </Card>
      </Section>

      {/* ---- Configuration health ---------------------------------------- */}
      <Section
        title="Configuration"
        description="Things that fail silently if they are not set. Worth checking after any deployment."
      >
        <div className="space-y-3">
          <HealthRow
            ok={paystackReady}
            label="Paystack keys"
            okText={
              live
                ? "Live keys configured — real payments earn real commission."
                : "TEST keys configured. Test payments create commissions, but no real money is moving."
            }
            badText="Not configured. Online payments cannot be taken, so no commission can be earned from the gateway. Set PAYSTACK_SECRET_KEY."
            warn={paystackReady && !live}
          />

          <HealthRow
            ok={secretSet}
            label="Referral cookie secret"
            okText="AFFILIATE_COOKIE_SECRET is set. Referral cookies survive a database credential change."
            badText="AFFILIATE_COOKIE_SECRET is not set. Referral tracking works, but the signing key is derived from DATABASE_URL — so if that connection string ever changes, every referral cookie already in a browser is invalidated and visitors mid-window must click a referral link again. Attribution records themselves are not lost. Set a long random value in production."
            warn={!secretSet}
          />

          <HealthRow
            ok={settings.autoApproveAffiliates}
            warn={!settings.autoApproveAffiliates}
            label="Application approval"
            okText={
              settings.autoApproveHoldSeconds === 0
                ? "Automatic. A clean application is approved inside the sign-up request, and anything the screen refers waits here for you. No scheduler is involved: the decision is made on the request path, so nothing depends on a cron job this hosting plan cannot run often enough."
                : `Automatic after a ${settings.autoApproveHoldSeconds}-second hold. The applicant's own status page completes the approval when the window elapses, so the wait is the hold and nothing more.`
            }
            badText="Switched off. Every application waits for a person, including the ones that pass every check, while the sign-up page still tells applicants they are approved within minutes."
          />

          <HealthRow
            ok
            label="Webhook endpoint"
            okText="/api/payments/webhook handles charge.success, transfer.success, refund.processed and charge.reversed. Confirm the URL is set on the Paystack dashboard under Settings → API Keys & Webhooks."
          />
        </div>
      </Section>

      <div className="rounded-2xl border border-ink-200/60 bg-surface p-5">
        <h2 className="mb-2 font-display text-base font-bold text-ink-950">
          Current effective configuration
        </h2>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <Fact term="Default commission" value={formatBps(settings.defaultCommissionBps)} />
          <Fact term="Minimum withdrawal" value={formatKobo(settings.minWithdrawalSubunit)} />
          <Fact term="Attribution window" value={`${settings.attributionDays} days`} />
          <Fact
            term="Commission approval"
            value={settings.autoApproveCommissions ? "Automatic" : "Manual (recommended)"}
          />
          <Fact
            term="Application approval"
            value={
              settings.autoApproveAffiliates
                ? settings.autoApproveHoldSeconds === 0
                  ? "Automatic — during sign-up"
                  : `Automatic — after ${settings.autoApproveHoldSeconds}s`
                : "Manual"
            }
          />
        </dl>
        <p className="mt-3 text-xs text-ink-500">
          Settings are cached for up to a minute per server instance, so a
          change can take that long to appear everywhere.
        </p>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function HealthRow({
  ok,
  warn = false,
  label,
  okText,
  badText,
}: {
  ok: boolean;
  warn?: boolean;
  label: string;
  okText: string;
  badText?: string;
}) {
  const tone =
    !ok || warn
      ? "border-amber-200 bg-amber-50 text-amber-900"
      : "border-emerald-200 bg-emerald-50 text-emerald-900";

  return (
    <div className={`flex items-start gap-3 rounded-xl border p-4 ${tone}`}>
      {!ok || warn ? (
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      ) : (
        <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      )}
      <div>
        <p className="text-sm font-semibold">{label}</p>
        <p className="mt-1 text-sm leading-relaxed">{ok ? okText : (badText ?? okText)}</p>
      </div>
    </div>
  );
}

function Fact({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-ink-200/60 pb-2">
      <dt className="text-ink-500">{term}</dt>
      <dd className="font-medium text-ink-950">{value}</dd>
    </div>
  );
}

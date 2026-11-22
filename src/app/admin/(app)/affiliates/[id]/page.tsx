import Link from "next/link";
import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ArrowLeft, MessageCircle } from "lucide-react";

import { getStaffUser, can } from "@/lib/auth";
import {
  affiliatePerformance,
  getAffiliateById,
  linkEnquiryToClient,
  listCommissions,
  listReferrals,
  recentClicks,
  setAffiliateNote,
  setAffiliateStatus,
  setCommissionRate,
} from "@/lib/affiliate/admin";
import { affiliateBalance, ledgerPage } from "@/lib/affiliate/ledger";
import { approveAllPending, approveCommission, reverseCommission } from "@/lib/affiliate/commissions";
import { getAffiliateSettings } from "@/lib/affiliate/settings";
import {
  AFFILIATE_STATUSES,
  AFFILIATE_STATUS_META,
  COMMISSION_STATUS_META,
  MAX_COMMISSION_BPS,
  MIN_COMMISSION_BPS,
  formatBps,
  formatKobo,
  referralLink,
  type AffiliateStatus,
  type CommissionStatus,
} from "@/lib/affiliate/constants";
import { SITE_URL } from "@/lib/seo";
import {
  Card,
  Cell,
  EmptyState,
  NotPermitted,
  Row,
  Section,
  StatTile,
  StatusPill,
  Table,
} from "@/components/affiliate/Primitives";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const affiliate = await getAffiliateById(id);
  return { title: affiliate ? affiliate.name : "Affiliate" };
}

/**
 * `/admin/affiliates/[id]` — everything about one affiliate.
 * ----------------------------------------------------------------------------
 * The screen an admin uses to make a decision: the application they wrote, the
 * traffic they have produced, what they have earned, and the controls to act
 * on it. All of it on one page, because approving an application while
 * reading it on another screen is how applications get approved unread.
 *
 * Every Server Action here re-reads the acting user and re-checks the
 * capability. The page guard decides what is rendered; the action guards decide
 * what can be done, and they are the ones that matter.
 */
export default async function AdminAffiliateDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getStaffUser();
  if (!can(user, "manage-affiliates")) return <NotPermitted />;

  const { id } = await params;
  const affiliate = await getAffiliateById(id);
  if (!affiliate) notFound();

  const [balance, settings, referrals, commissions, clicks, ledger, performance] =
    await Promise.all([
      affiliateBalance(id),
      getAffiliateSettings(),
      listReferrals({ affiliateId: id, limit: 25 }),
      listCommissions({ affiliateId: id, limit: 25 }),
      recentClicks(id, 10),
      ledgerPage(id, { limit: 25 }),
      affiliatePerformance(30),
    ]);

  const mine = performance.find((p) => p.id === id);
  const effectiveRate = affiliate.commissionRateBps ?? settings.defaultCommissionBps;
  const statusMeta =
    AFFILIATE_STATUS_META[affiliate.status as AffiliateStatus] ??
    AFFILIATE_STATUS_META.pending;

  /* ---- Server Actions ---------------------------------------------------- */

  async function changeStatus(formData: FormData) {
    "use server";
    const actor = await getStaffUser();
    if (!can(actor, "manage-affiliates")) throw new Error("Not permitted");

    const next = String(formData.get("status") || "");
    const reason = String(formData.get("reason") || "").trim();
    const target = String(formData.get("id") || "");

    if (!AFFILIATE_STATUSES.includes(next as AffiliateStatus)) {
      throw new Error(`Unknown status: ${next}`);
    }

    await setAffiliateStatus(target, next as AffiliateStatus, actor!.id, reason || null);
    revalidatePath(`/admin/affiliates/${target}`);
    revalidatePath("/admin/affiliates");
  }

  /**
   * Change the commission rate.
   *
   * The form takes a PERCENTAGE because that is what an admin thinks in, and
   * converts to basis points here — the one conversion site, so a rate cannot
   * be stored as "10" meaning 0.1% by a caller that forgot to multiply.
   *
   * An empty field clears the override back to the programme default rather
   * than setting 0%. Those are genuinely different intentions, and conflating
   * them would silently stop paying someone.
   */
  async function changeRate(formData: FormData) {
    "use server";
    const actor = await getStaffUser();
    if (!can(actor, "manage-affiliates")) throw new Error("Not permitted");

    const target = String(formData.get("id") || "");
    const raw = String(formData.get("percent") || "").trim();

    if (raw === "") {
      await setCommissionRate(target, null, actor!.id);
    } else {
      const percent = Number(raw);
      if (!Number.isFinite(percent)) throw new Error("Enter a percentage");

      const bps = Math.round(percent * 100);
      if (bps < MIN_COMMISSION_BPS || bps > MAX_COMMISSION_BPS) {
        throw new Error(
          `The rate must be between ${MIN_COMMISSION_BPS / 100}% and ${MAX_COMMISSION_BPS / 100}%`,
        );
      }

      const result = await setCommissionRate(target, bps, actor!.id);
      if (!result.ok) throw new Error(result.message ?? "Could not change the rate");
    }

    revalidatePath(`/admin/affiliates/${target}`);
    revalidatePath("/admin/affiliates");
  }

  async function saveNote(formData: FormData) {
    "use server";
    const actor = await getStaffUser();
    if (!can(actor, "manage-affiliates")) throw new Error("Not permitted");

    const target = String(formData.get("id") || "");
    await setAffiliateNote(target, String(formData.get("note") || ""), actor!.id);
    revalidatePath(`/admin/affiliates/${target}`);
  }

  async function approveOne(formData: FormData) {
    "use server";
    const actor = await getStaffUser();
    if (!can(actor, "manage-payouts")) throw new Error("Not permitted");

    const result = await approveCommission(String(formData.get("commissionId") || ""), actor!.id);
    if (!result.ok) throw new Error(result.message ?? "Could not approve that commission");

    revalidatePath(`/admin/affiliates/${String(formData.get("id") || "")}`);
    revalidatePath("/admin/affiliates/commissions");
  }

  async function approveAll(formData: FormData) {
    "use server";
    const actor = await getStaffUser();
    if (!can(actor, "manage-payouts")) throw new Error("Not permitted");

    const target = String(formData.get("id") || "");
    await approveAllPending(target, actor!.id);

    revalidatePath(`/admin/affiliates/${target}`);
    revalidatePath("/admin/affiliates/commissions");
  }

  async function reverseOne(formData: FormData) {
    "use server";
    const actor = await getStaffUser();
    if (!can(actor, "manage-payouts")) throw new Error("Not permitted");

    const reason = String(formData.get("reason") || "").trim();
    if (!reason) throw new Error("A reversal needs a reason — the affiliate is shown it");

    const result = await reverseCommission(
      String(formData.get("commissionId") || ""),
      actor!.id,
      reason,
    );
    if (!result.ok) throw new Error(result.message ?? "Could not reverse that commission");

    revalidatePath(`/admin/affiliates/${String(formData.get("id") || "")}`);
    revalidatePath("/admin/affiliates/commissions");
  }

  async function linkClient(formData: FormData) {
    "use server";
    const actor = await getStaffUser();
    if (!can(actor, "manage-affiliates")) throw new Error("Not permitted");

    await linkEnquiryToClient({
      attributionId: String(formData.get("attributionId") || ""),
      clientEmail: String(formData.get("clientEmail") || "").trim() || null,
      clientName: String(formData.get("clientName") || "").trim() || null,
      adminNote: String(formData.get("adminNote") || "").trim() || null,
      adminUserId: actor!.id,
    });

    revalidatePath(`/admin/affiliates/${String(formData.get("id") || "")}`);
  }

  /* ---- Render ------------------------------------------------------------ */

  return (
    <div>
      <Link
        href="/admin/affiliates"
        className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-600 transition-colors hover:text-brand-500"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> All affiliates
      </Link>

      <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl font-black text-ink-950">
              {affiliate.name}
            </h1>
            <StatusPill tone={statusMeta.tone}>{statusMeta.label}</StatusPill>
          </div>
          <p className="mt-1.5 text-sm text-ink-600">
            {affiliate.email}
            {affiliate.phone ? ` · ${affiliate.phone}` : ""}
          </p>
          <p className="mt-1 text-xs text-ink-500">
            Code <span className="font-mono text-ink-700">{affiliate.referralCode}</span> ·
            joined{" "}
            {affiliate.createdAt?.toLocaleDateString("en-NG", {
              day: "numeric",
              month: "long",
              year: "numeric",
            }) ?? "—"}
            {affiliate.lastLoginAt
              ? ` · last signed in ${affiliate.lastLoginAt.toLocaleDateString("en-NG")}`
              : " · never signed in"}
          </p>
        </div>

        {/* Status controls, with a reason field. The reason is shown to the
            affiliate on their status screen, which is why it is offered here
            rather than being an afterthought in a note. */}
        <form action={changeStatus} className="w-full max-w-sm rounded-2xl border border-ink-200/60 bg-surface p-4">
          <input type="hidden" name="id" value={affiliate.id} />
          <label htmlFor="status" className="mb-1.5 block text-xs font-medium uppercase tracking-[0.1em] text-ink-500">
            Change status
          </label>
          <select
            id="status"
            name="status"
            defaultValue={affiliate.status}
            className="mb-2 w-full rounded-xl border border-ink-200 bg-canvas px-3 py-2 text-sm text-ink-950 focus:border-brand-500/50 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          >
            {AFFILIATE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {AFFILIATE_STATUS_META[s].label}
              </option>
            ))}
          </select>
          <input
            name="reason"
            defaultValue={affiliate.statusReason ?? ""}
            placeholder="Reason (shown to the affiliate)"
            className="mb-2 w-full rounded-xl border border-ink-200 bg-canvas px-3 py-2 text-sm text-ink-950 placeholder-ink-400 focus:border-brand-500/50 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
          <button
            type="submit"
            className="w-full rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-4 py-2.5 text-sm font-semibold text-on-brand shadow-layered-brand"
          >
            Save status
          </button>
        </form>
      </header>

      {/* Money */}
      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Balance (withdrawable)" value={formatKobo(balance.availableSubunit)} />
        <StatTile label="Pending commission" value={formatKobo(balance.pendingSubunit)} />
        <StatTile label="Lifetime earned" value={formatKobo(balance.lifetimeEarnedSubunit)} />
        <StatTile label="Paid out" value={formatKobo(balance.withdrawnSubunit)} />
      </div>

      {/* 30-day performance */}
      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Clicks (30 days)" value={mine?.clicks ?? 0} />
        <StatTile label="Leads (30 days)" value={mine?.leads ?? 0} />
        <StatTile label="Conversions (30 days)" value={mine?.conversions ?? 0} />
        <StatTile
          label="Referred revenue (30 days)"
          value={formatKobo(mine?.revenueSubunit ?? 0)}
        />
      </div>

      <div className="mb-10 grid gap-6 lg:grid-cols-2">
        {/* The application. What the admin is actually deciding on. */}
        <Card>
          <h2 className="mb-4 font-display text-base font-bold text-ink-950">
            Their application
          </h2>
          <dl className="space-y-4 text-sm">
            <div>
              <dt className="text-xs font-medium uppercase tracking-[0.1em] text-ink-500">
                Who they will refer
              </dt>
              <dd className="mt-1 leading-relaxed text-ink-700">
                {affiliate.audience || <span className="text-ink-500">Not given</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-[0.1em] text-ink-500">
                How they will promote
              </dt>
              <dd className="mt-1 leading-relaxed text-ink-700">
                {affiliate.promotionPlan || <span className="text-ink-500">Not given</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-[0.1em] text-ink-500">
                Website or profile
              </dt>
              <dd className="mt-1 break-all text-ink-700">
                {affiliate.website || <span className="text-ink-500">Not given</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-[0.1em] text-ink-500">
                Terms accepted
              </dt>
              <dd className="mt-1 text-ink-700">
                {affiliate.termsAcceptedAt
                  ? affiliate.termsAcceptedAt.toLocaleString("en-NG")
                  : "Not recorded"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-[0.1em] text-ink-500">
                Reviewed by
              </dt>
              <dd className="mt-1 text-ink-700">
                {!affiliate.reviewedAt ? (
                  <span className="text-ink-500">Not yet reviewed</span>
                ) : affiliate.reviewerName ? (
                  <>
                    {affiliate.reviewerName}
                    <span className="text-ink-500">
                      {" "}
                      &middot; {affiliate.reviewedAt.toLocaleString("en-NG")}
                    </span>
                  </>
                ) : (
                  /*
                   * A set review time with no reviewer is the automated
                   * screen's own decision — see the note on the query. Worth
                   * stating plainly: an admin looking at a live affiliate
                   * should be able to tell at a glance whether a person ever
                   * read this application.
                   */
                  <>
                    <span className="font-medium">Approved automatically</span>
                    <span className="text-ink-500">
                      {" "}
                      &middot; {affiliate.reviewedAt.toLocaleString("en-NG")} &middot; passed
                      every automated check
                    </span>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-[0.1em] text-ink-500">
                Referral link
              </dt>
              <dd className="mt-1 break-all font-mono text-xs text-ink-600">
                {referralLink(SITE_URL, affiliate.referralCode)}
              </dd>
            </div>
          </dl>
        </Card>

        <div className="space-y-6">
          {/* Rate */}
          <Card>
            <h2 className="mb-1 font-display text-base font-bold text-ink-950">
              Commission rate
            </h2>
            <p className="mb-4 text-sm text-ink-600">
              Currently <strong className="text-ink-950">{formatBps(effectiveRate)}</strong>
              {affiliate.commissionRateBps === null
                ? " (programme default)"
                : " (set for this affiliate)"}
              . Changing it affects future payments only — existing commissions
              keep the rate they were calculated at.
            </p>
            <form action={changeRate} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="id" value={affiliate.id} />
              <div className="flex-1">
                <label htmlFor="percent" className="mb-1.5 block text-xs font-medium text-ink-600">
                  Rate (%)
                </label>
                <input
                  id="percent"
                  name="percent"
                  inputMode="decimal"
                  placeholder={String(settings.defaultCommissionBps / 100)}
                  defaultValue={
                    affiliate.commissionRateBps === null
                      ? ""
                      : String(affiliate.commissionRateBps / 100)
                  }
                  className="w-full rounded-xl border border-ink-200 bg-canvas px-3 py-2 text-sm tabular-nums text-ink-950 focus:border-brand-500/50 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl border border-ink-200 bg-canvas px-4 py-2 text-sm font-semibold text-ink-700 transition-colors hover:border-brand-500/40 hover:text-brand-500"
              >
                Save rate
              </button>
            </form>
            <p className="mt-2 text-xs text-ink-500">
              Leave empty to use the programme default (
              {formatBps(settings.defaultCommissionBps)}). Maximum{" "}
              {MAX_COMMISSION_BPS / 100}%.
            </p>
          </Card>

          {/* Internal note */}
          <Card>
            <h2 className="mb-1 font-display text-base font-bold text-ink-950">
              Internal note
            </h2>
            <p className="mb-3 text-sm text-ink-600">
              Staff only. The affiliate never sees this.
            </p>
            <form action={saveNote}>
              <input type="hidden" name="id" value={affiliate.id} />
              <textarea
                name="note"
                rows={4}
                defaultValue={affiliate.adminNote ?? ""}
                placeholder="Anything the team should know about this affiliate."
                className="w-full resize-y rounded-xl border border-ink-200 bg-canvas px-3 py-2 text-sm text-ink-950 placeholder-ink-400 focus:border-brand-500/50 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              />
              <button
                type="submit"
                className="mt-2 rounded-xl border border-ink-200 bg-canvas px-4 py-2 text-sm font-semibold text-ink-700 transition-colors hover:border-brand-500/40 hover:text-brand-500"
              >
                Save note
              </button>
            </form>
          </Card>

          {/* Bank details */}
          <Card>
            <h2 className="mb-3 font-display text-base font-bold text-ink-950">
              Payout account
            </h2>
            {affiliate.bankAccountNumber ? (
              <dl className="space-y-1.5 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-500">Bank</dt>
                  <dd className="text-ink-950">{affiliate.bankName}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-500">Account name</dt>
                  <dd className="text-ink-950">{affiliate.bankAccountName}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-500">Account number</dt>
                  <dd className="font-mono text-ink-950">{affiliate.bankAccountNumber}</dd>
                </div>
              </dl>
            ) : (
              <p className="text-sm text-ink-500">
                No bank details yet. They cannot request a withdrawal until they
                add them.
              </p>
            )}
          </Card>
        </div>
      </div>

      {/* Commissions */}
      <Section
        title="Commissions"
        description="One per verified payment. Approve to make it withdrawable; reverse if the payment was refunded."
        action={
          balance.pendingSubunit > 0 && can(user, "manage-payouts") ? (
            <form action={approveAll}>
              <input type="hidden" name="id" value={affiliate.id} />
              <button
                type="submit"
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
              >
                Approve all pending ({formatKobo(balance.pendingSubunit)})
              </button>
            </form>
          ) : null
        }
      >
        {commissions.length === 0 ? (
          <EmptyState title="No commissions yet" body="Nothing this affiliate has referred has produced a verified payment." />
        ) : (
          <Table
            caption="This affiliate's commissions"
            head={["Payment ref", "Client", "Amount", "Rate", "Commission", "Source", "Status", ""]}
          >
            {commissions.map((c) => {
              const meta =
                COMMISSION_STATUS_META[c.status as CommissionStatus] ??
                COMMISSION_STATUS_META.pending;

              return (
                <Row key={c.id}>
                  <Cell label="Payment ref">
                    <span className="font-mono text-xs text-ink-600">
                      {c.paymentReference ?? "—"}
                    </span>
                  </Cell>
                  <Cell label="Client">
                    <span className="text-xs text-ink-600">{c.customerEmail ?? "—"}</span>
                  </Cell>
                  <Cell label="Amount" numeric>
                    {formatKobo(c.eligibleAmountSubunit)}
                  </Cell>
                  <Cell label="Rate" numeric>
                    {formatBps(c.rateBps)}
                  </Cell>
                  <Cell label="Commission" numeric>
                    <strong className="text-ink-950">{formatKobo(c.amountSubunit)}</strong>
                  </Cell>
                  <Cell label="Source">
                    <span className="text-xs text-ink-600">
                      {c.source === "offline" ? "Bank transfer" : "Paystack"}
                    </span>
                  </Cell>
                  <Cell label="Status">
                    <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                  </Cell>
                  <Cell label="">
                    {can(user, "manage-payouts") && c.status === "pending" ? (
                      <form action={approveOne} className="inline">
                        <input type="hidden" name="id" value={affiliate.id} />
                        <input type="hidden" name="commissionId" value={c.id} />
                        <button
                          type="submit"
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                        >
                          Approve
                        </button>
                      </form>
                    ) : can(user, "manage-payouts") && c.status !== "reversed" ? (
                      <form action={reverseOne} className="flex flex-wrap justify-end gap-1.5 sm:justify-start">
                        <input type="hidden" name="id" value={affiliate.id} />
                        <input type="hidden" name="commissionId" value={c.id} />
                        <input
                          name="reason"
                          required
                          placeholder="Reason"
                          className="w-28 rounded-lg border border-ink-200 bg-canvas px-2 py-1 text-xs text-ink-950 placeholder-ink-400"
                        />
                        <button
                          type="submit"
                          className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                        >
                          Reverse
                        </button>
                      </form>
                    ) : null}
                  </Cell>
                </Row>
              );
            })}
          </Table>
        )}
      </Section>

      {/* Referrals, with the client-linking control */}
      <Section
        title="Referred leads"
        description="Link an enquiry to a client's email so their later payments are attributed automatically — this is how a WhatsApp conversation becomes a tracked referral."
      >
        {referrals.length === 0 ? (
          <EmptyState title="No referrals yet" body="Nobody has opened this affiliate's link." />
        ) : (
          <Table
            caption="Leads referred by this affiliate"
            head={["Enquiry ref", "Client", "Activity", "Revenue", "Status", "Link to client"]}
          >
            {referrals.map((r) => (
              <Row key={r.id}>
                <Cell label="Enquiry ref">
                  <span className="font-mono text-xs font-medium text-ink-800">
                    {r.enquiryRef}
                  </span>
                  <span className="block text-xs text-ink-500">
                    {r.createdAt?.toLocaleDateString("en-NG") ?? ""}
                  </span>
                </Cell>

                <Cell label="Client">
                  {r.clientEmail || r.clientName ? (
                    <span className="text-xs text-ink-700">
                      {r.clientName ?? "—"}
                      <span className="block text-ink-500">{r.clientEmail ?? ""}</span>
                    </span>
                  ) : (
                    <span className="text-xs text-ink-500">Not identified</span>
                  )}
                </Cell>

                <Cell label="Activity">
                  <span className="inline-flex flex-wrap items-center gap-2 text-xs text-ink-600">
                    <span className="tabular-nums">{r.clickCount} visits</span>
                    {r.whatsappClicks > 0 ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <MessageCircle className="h-3 w-3" aria-hidden />
                        {r.whatsappClicks}
                      </span>
                    ) : null}
                    {r.lastEnquiryChannel ? (
                      <span className="text-ink-500">via {r.lastEnquiryChannel}</span>
                    ) : null}
                  </span>
                </Cell>

                <Cell label="Revenue" numeric>
                  {r.revenueSubunit > 0 ? formatKobo(r.revenueSubunit) : "—"}
                </Cell>

                <Cell label="Status">
                  {r.convertedAt ? (
                    <StatusPill tone="positive">Converted</StatusPill>
                  ) : (
                    <StatusPill tone="warning">Active</StatusPill>
                  )}
                </Cell>

                <Cell label="Link to client">
                  <form action={linkClient} className="flex flex-wrap justify-end gap-1.5 sm:justify-start">
                    <input type="hidden" name="id" value={affiliate.id} />
                    <input type="hidden" name="attributionId" value={r.id} />
                    <input
                      name="clientName"
                      defaultValue={r.clientName ?? ""}
                      placeholder="Name"
                      className="w-24 rounded-lg border border-ink-200 bg-canvas px-2 py-1 text-xs text-ink-950 placeholder-ink-400"
                    />
                    <input
                      name="clientEmail"
                      type="email"
                      defaultValue={r.clientEmail ?? ""}
                      placeholder="Email"
                      className="w-36 rounded-lg border border-ink-200 bg-canvas px-2 py-1 text-xs text-ink-950 placeholder-ink-400"
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-ink-200 bg-canvas px-2.5 py-1 text-xs font-medium text-ink-700 hover:border-brand-500/40 hover:text-brand-500"
                    >
                      Save
                    </button>
                  </form>
                </Cell>
              </Row>
            ))}
          </Table>
        )}
      </Section>

      {/* Ledger */}
      <Section
        title="Balance ledger"
        description="Append-only. The affiliate's balance is the sum of this list — nothing else."
      >
        {ledger.length === 0 ? (
          <EmptyState title="No ledger entries" body="Entries appear when a commission is approved or a withdrawal requested." />
        ) : (
          <Table caption="Ledger entries" head={["Date", "Entry", "Detail", "Amount", "Balance"]}>
            {ledger.map((e) => (
              <Row key={e.id}>
                <Cell label="Date">
                  <span className="text-xs text-ink-600">
                    {e.createdAt?.toLocaleDateString("en-NG") ?? "—"}
                  </span>
                </Cell>
                <Cell label="Entry">
                  <span className="text-xs text-ink-700">{e.entryType}</span>
                </Cell>
                <Cell label="Detail">
                  <span className="text-xs text-ink-500">{e.note ?? "—"}</span>
                </Cell>
                <Cell label="Amount" numeric>
                  <span
                    className={
                      e.amountSubunit >= 0 ? "font-medium text-emerald-700" : "font-medium text-ink-700"
                    }
                  >
                    {e.amountSubunit >= 0 ? "+" : "−"}
                    {formatKobo(Math.abs(e.amountSubunit))}
                  </span>
                </Cell>
                <Cell label="Balance" numeric>
                  {formatKobo(e.balanceAfter)}
                </Cell>
              </Row>
            ))}
          </Table>
        )}
      </Section>

      {/* Clicks */}
      <Section title="Recent clicks" description="The ten most recent arrivals on this affiliate's link.">
        {clicks.length === 0 ? (
          <EmptyState title="No clicks yet" />
        ) : (
          <Table caption="Recent referral clicks" head={["When", "Landed on", "Came from", "Type"]}>
            {clicks.map((c) => (
              <Row key={c.id}>
                <Cell label="When">
                  <span className="text-xs text-ink-600">
                    {c.createdAt?.toLocaleString("en-NG") ?? "—"}
                  </span>
                </Cell>
                <Cell label="Landed on">
                  <span className="font-mono text-xs text-ink-600">{c.landingPath ?? "/"}</span>
                </Cell>
                <Cell label="Came from">
                  <span className="text-xs text-ink-600">{c.referrerHost ?? "Direct"}</span>
                </Cell>
                <Cell label="Type">
                  <span className="text-xs text-ink-600">
                    {c.isUnique ? "New visitor" : "Return visit"}
                  </span>
                </Cell>
              </Row>
            ))}
          </Table>
        )}
      </Section>
    </div>
  );
}

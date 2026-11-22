import Link from "next/link";
import { revalidatePath } from "next/cache";
import { ArrowLeft, Banknote, CheckCircle2, Info } from "lucide-react";

import { getStaffUser, can } from "@/lib/auth";
import { listOfflinePayments, pendingOfflineCount } from "@/lib/affiliate/admin";
import {
  cancelOfflinePayment,
  recordOfflinePayment,
  verifyOfflinePayment,
} from "@/lib/affiliate/offline";
import { offlinePaymentSchema } from "@/lib/affiliate/schemas";
import {
  OFFLINE_METHODS,
  formatKobo,
  milestoneLabelSafe,
  nairaToKobo,
} from "@/lib/affiliate/constants";
import { MILESTONES, PAYABLE_SERVICES } from "@/lib/payments/options";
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
import { cn } from "@/lib/utils";

export const metadata = { title: "Offline payments" };
export const dynamic = "force-dynamic";

/**
 * `/admin/affiliates/payments` — bank transfers and WhatsApp payments.
 * ----------------------------------------------------------------------------
 * The other half of the referral story. A referred visitor taps WhatsApp, gets
 * an enquiry reference in their prefilled message, has the whole conversation
 * off-site and pays by bank transfer. None of that touches Paystack, so this
 * is where that money enters the system.
 *
 * TWO PEOPLE, TWO STEPS. A consultant can RECORD a payment they were told
 * about; only an administrator can VERIFY that it arrived. Recording creates a
 * `pending` row and earns nothing. Verifying is what sets `paidAt` and creates
 * the commission.
 *
 * That separation is the only control available on this rail — there is no
 * gateway to vouch for the money — so the page is built around it rather than
 * offering a single "add a paid payment" form.
 */
export default async function AdminOfflinePaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await getStaffUser();

  // A consultant may record payments, so the page itself is not admin-only.
  // The verify control below is.
  if (!can(user, "record-payments")) return <NotPermitted what="Payment recording" />;

  const params = await searchParams;
  const status = ["pending", "success", "failed"].includes(params.status ?? "")
    ? params.status
    : undefined;

  const [rows, pendingCount] = await Promise.all([
    listOfflinePayments({ status, limit: 50 }),
    pendingOfflineCount(),
  ]);

  const canVerify = can(user, "verify-payments");

  /**
   * Record a payment. Creates a `pending` row — never a verified one.
   *
   * Validated with the same zod schema the shape is defined by, so the server
   * action and any future API route enforce identical rules. Note there is no
   * `status` field anywhere in that schema: there is nothing a single form
   * submission could set to mark money received and earn a commission in one
   * step.
   */
  async function record(formData: FormData) {
    "use server";

    const actor = await getStaffUser();
    if (!can(actor, "record-payments")) throw new Error("Not permitted");

    const parsed = offlinePaymentSchema.safeParse({
      customerName: formData.get("customerName"),
      customerEmail: formData.get("customerEmail"),
      customerPhone: formData.get("customerPhone") ?? "",
      service: formData.get("service"),
      milestone: formData.get("milestone"),
      amount: formData.get("amount"),
      offlineMethod: formData.get("offlineMethod"),
      evidenceRef: formData.get("evidenceRef") ?? "",
      enquiryRef: formData.get("enquiryRef") ?? "",
      note: formData.get("note") ?? "",
    });

    if (!parsed.success) {
      // Thrown rather than returned: the existing admin area uses throwing
      // Server Actions (see posts/new), and Next surfaces the message in the
      // error boundary. Consistency matters more here than a nicer form.
      throw new Error(parsed.error.issues[0]?.message ?? "Please check the form");
    }

    const result = await recordOfflinePayment({
      customerName: parsed.data.customerName,
      customerEmail: parsed.data.customerEmail,
      customerPhone: parsed.data.customerPhone || null,
      service: parsed.data.service,
      milestone: parsed.data.milestone,
      amountSubunit: nairaToKobo(parsed.data.amount),
      offlineMethod: parsed.data.offlineMethod,
      evidenceRef: parsed.data.evidenceRef || null,
      enquiryRef: parsed.data.enquiryRef || null,
      note: parsed.data.note || null,
      staffUserId: actor!.id,
    });

    if (result.state === "error") throw new Error(result.message);

    revalidatePath("/admin/affiliates/payments");
    revalidatePath("/admin/affiliates");
  }

  /** Confirm the money arrived. ADMIN ONLY, and this is what pays a commission. */
  async function verify(formData: FormData) {
    "use server";

    const actor = await getStaffUser();
    if (!can(actor, "verify-payments")) throw new Error("Not permitted");

    const result = await verifyOfflinePayment(String(formData.get("id") || ""), actor!.id);
    if (result.state === "error") throw new Error(result.message);

    revalidatePath("/admin/affiliates/payments");
    revalidatePath("/admin/affiliates/commissions");
    revalidatePath("/admin/affiliates");
  }

  /** The money never arrived, or has gone back out. Reverses any commission. */
  async function cancel(formData: FormData) {
    "use server";

    const actor = await getStaffUser();
    if (!can(actor, "verify-payments")) throw new Error("Not permitted");

    const reason = String(formData.get("reason") || "").trim();
    if (!reason) throw new Error("Give a reason — it is recorded against the payment");

    const result = await cancelOfflinePayment(
      String(formData.get("id") || ""),
      actor!.id,
      reason,
    );
    if (!result.ok) throw new Error(result.message ?? "Could not cancel that payment");

    revalidatePath("/admin/affiliates/payments");
    revalidatePath("/admin/affiliates/commissions");
  }

  const fieldBase =
    "w-full rounded-xl border border-ink-200 bg-canvas px-3 py-2.5 text-sm text-ink-950 placeholder-ink-400 focus:border-brand-500/50 focus:outline-none focus:ring-2 focus:ring-brand-500/30";
  const labelBase = "mb-1.5 block text-xs font-medium text-ink-600";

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
          Offline payments
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-600">
          Bank transfers, cash and card-terminal payments — anything that did
          not go through Paystack. Record it, then confirm it once the money is
          in the account.
        </p>
      </header>

      <div className="mb-8 grid gap-4 sm:grid-cols-2">
        <StatTile
          label="Awaiting verification"
          value={pendingCount}
          hint="Recorded but not yet confirmed. These earn nothing until verified."
          emphasis={pendingCount > 0}
          icon={Banknote}
        />
        <StatTile
          label="Your permission"
          value={canVerify ? "Can verify" : "Record only"}
          hint={
            canVerify
              ? "You can confirm that money has arrived."
              : "An administrator must confirm payments you record."
          }
          icon={CheckCircle2}
        />
      </div>

      {/* ---- Record a payment -------------------------------------------- */}
      <Section
        title="Record a payment"
        description="Creates a pending record. It earns no commission until an administrator confirms the money has arrived."
      >
        <Card>
          <form action={record} className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="customerName" className={labelBase}>
                Client name
              </label>
              <input id="customerName" name="customerName" required className={fieldBase} />
            </div>

            <div>
              <label htmlFor="customerEmail" className={labelBase}>
                Client email
              </label>
              <input
                id="customerEmail"
                name="customerEmail"
                type="email"
                required
                className={fieldBase}
              />
              <p className="mt-1 text-xs text-ink-500">
                Used to match an existing referral if no enquiry reference is given.
              </p>
            </div>

            <div>
              <label htmlFor="customerPhone" className={labelBase}>
                Client phone <span className="text-ink-400">(optional)</span>
              </label>
              <input id="customerPhone" name="customerPhone" type="tel" className={fieldBase} />
            </div>

            <div>
              <label htmlFor="enquiryRef" className={labelBase}>
                Enquiry reference <span className="text-ink-400">(optional)</span>
              </label>
              <input
                id="enquiryRef"
                name="enquiryRef"
                placeholder="ENQ-7K3QB9"
                className={cn(fieldBase, "font-mono")}
              />
              <p className="mt-1 text-xs text-ink-500">
                From the client&apos;s WhatsApp message. The affiliate is taken
                from our record of that reference, not from what is typed here.
              </p>
            </div>

            <div>
              <label htmlFor="service" className={labelBase}>
                Service
              </label>
              <select id="service" name="service" required className={fieldBase}>
                {PAYABLE_SERVICES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="milestone" className={labelBase}>
                Instalment
              </label>
              <select id="milestone" name="milestone" required defaultValue="deposit" className={fieldBase}>
                {MILESTONES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="amount" className={labelBase}>
                Amount received (₦)
              </label>
              <input
                id="amount"
                name="amount"
                inputMode="decimal"
                required
                placeholder="75000"
                className={cn(fieldBase, "tabular-nums")}
              />
            </div>

            <div>
              <label htmlFor="offlineMethod" className={labelBase}>
                How it was paid
              </label>
              <select
                id="offlineMethod"
                name="offlineMethod"
                required
                defaultValue="bank-transfer"
                className={fieldBase}
              >
                {OFFLINE_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="evidenceRef" className={labelBase}>
                Evidence reference <span className="text-ink-400">(optional)</span>
              </label>
              <input
                id="evidenceRef"
                name="evidenceRef"
                placeholder="Teller number, transfer ref, screenshot id"
                className={fieldBase}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="note" className={labelBase}>
                Note <span className="text-ink-400">(optional)</span>
              </label>
              <textarea id="note" name="note" rows={2} className={cn(fieldBase, "resize-y")} />
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                className="rounded-xl bg-gradient-to-r from-brand-400 to-brand-500 px-5 py-3 text-sm font-semibold text-on-brand shadow-layered-brand"
              >
                Record payment
              </button>
            </div>
          </form>
        </Card>
      </Section>

      {/* ---- Queue -------------------------------------------------------- */}
      <div className="mb-6 flex flex-wrap gap-2">
        <FilterTab href="/admin/affiliates/payments" active={!status}>
          All
        </FilterTab>
        <FilterTab href="/admin/affiliates/payments?status=pending" active={status === "pending"}>
          Awaiting verification
        </FilterTab>
        <FilterTab href="/admin/affiliates/payments?status=success" active={status === "success"}>
          Verified
        </FilterTab>
        <FilterTab href="/admin/affiliates/payments?status=failed" active={status === "failed"}>
          Cancelled
        </FilterTab>
      </div>

      <Section title="Recorded payments">
        {rows.length === 0 ? (
          <EmptyState
            icon={Banknote}
            title="Nothing recorded"
            body="Offline payments you record will appear here for verification."
          />
        ) : (
          <Table
            caption="Offline payments"
            head={[
              "Reference",
              "Client",
              "Service",
              "Amount",
              "Affiliate",
              "Recorded by",
              "Status",
              "Action",
            ]}
          >
            {rows.map((p) => (
              <Row key={p.id}>
                <Cell label="Reference">
                  <span className="font-mono text-xs text-ink-600">{p.reference}</span>
                  <span className="block text-xs text-ink-500">
                    {p.createdAt?.toLocaleDateString("en-NG") ?? ""}
                  </span>
                </Cell>

                <Cell label="Client">
                  <span className="text-xs text-ink-700">
                    {p.customerName}
                    <span className="block text-ink-500">{p.customerEmail}</span>
                  </span>
                </Cell>

                <Cell label="Service">
                  <span className="text-xs text-ink-600">
                    {p.service}
                    <span className="block text-ink-500">
                      {milestoneLabelSafe(p.milestone)}
                    </span>
                  </span>
                </Cell>

                <Cell label="Amount" numeric>
                  <strong className="text-ink-950">{formatKobo(p.amountSubunit)}</strong>
                </Cell>

                <Cell label="Affiliate">
                  {p.affiliateId ? (
                    <Link
                      href={`/admin/affiliates/${p.affiliateId}`}
                      className="text-xs font-medium text-brand-500 hover:underline"
                    >
                      {p.affiliateName}
                      <span className="block font-mono text-ink-500">
                        {p.enquiryRef ?? p.affiliateCode}
                      </span>
                    </Link>
                  ) : (
                    <span className="text-xs text-ink-500">Not referred</span>
                  )}
                </Cell>

                <Cell label="Recorded by">
                  <span className="text-xs text-ink-600">{p.recordedByName ?? "—"}</span>
                </Cell>

                <Cell label="Status">
                  {p.status === "success" ? (
                    <StatusPill tone="positive">Verified</StatusPill>
                  ) : p.status === "pending" ? (
                    <StatusPill tone="warning">Awaiting verification</StatusPill>
                  ) : (
                    <StatusPill tone="critical">Cancelled</StatusPill>
                  )}
                </Cell>

                <Cell label="Action">
                  {!canVerify ? (
                    <span className="text-xs text-ink-500">Admin only</span>
                  ) : p.status === "pending" ? (
                    <div className="flex flex-wrap justify-end gap-1.5 sm:justify-start">
                      <form action={verify}>
                        <input type="hidden" name="id" value={p.id} />
                        <button
                          type="submit"
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                        >
                          Confirm received
                        </button>
                      </form>
                      <form action={cancel} className="flex gap-1.5">
                        <input type="hidden" name="id" value={p.id} />
                        <input
                          name="reason"
                          required
                          placeholder="Reason"
                          className="w-24 rounded-lg border border-ink-200 bg-canvas px-2 py-1 text-xs text-ink-950 placeholder-ink-400"
                        />
                        <button
                          type="submit"
                          className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                        >
                          Cancel
                        </button>
                      </form>
                    </div>
                  ) : p.status === "success" ? (
                    <form action={cancel} className="flex flex-wrap justify-end gap-1.5 sm:justify-start">
                      <input type="hidden" name="id" value={p.id} />
                      <input
                        name="reason"
                        required
                        placeholder="Refund reason"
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
            ))}
          </Table>
        )}
      </Section>

      <div className="rounded-2xl border border-ink-200/60 bg-surface p-5">
        <h2 className="mb-2 flex items-center gap-2 font-display text-base font-bold text-ink-950">
          <Info className="h-4 w-4 text-brand-500" aria-hidden />
          The WhatsApp path, end to end
        </h2>
        <ol className="ml-5 list-decimal space-y-1.5 text-sm leading-relaxed text-ink-700">
          <li>
            A visitor opens an affiliate&apos;s link and is given a 30-day
            attribution and an enquiry reference.
          </li>
          <li>
            They tap the WhatsApp button. The prefilled message carries that
            reference, e.g. <span className="font-mono text-xs">ENQ-7K3QB9</span>.
          </li>
          <li>
            You agree the work on WhatsApp and they pay by bank transfer.
          </li>
          <li>
            Record it above, pasting their enquiry reference. The affiliate is
            resolved from our own record of that reference.
          </li>
          <li>
            An administrator confirms the money has arrived. Only then is the
            commission created.
          </li>
        </ol>
        <p className="mt-3 text-xs leading-relaxed text-ink-500">
          If the client never quoted a reference, leave the field blank — we
          still match on the email address if they contacted us through a form
          after clicking a referral link. If neither matches, the payment is
          recorded with no affiliate, which is correct: nobody referred it.
        </p>
      </div>
    </div>
  );
}

function FilterTab({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-full border px-3.5 py-2 text-xs font-medium transition-colors",
        active
          ? "border-brand-500/40 bg-brand-50 text-brand-500"
          : "border-ink-200 bg-surface text-ink-600 hover:border-brand-500/30",
      )}
    >
      {children}
    </Link>
  );
}

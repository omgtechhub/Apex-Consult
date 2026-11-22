import "server-only";

import { and, eq, gte, isNotNull, ne, sql } from "drizzle-orm";

import { db } from "@/db";
import { activityLog, affiliates } from "@/db/schema";

import { AUTO_APPROVE_MAX_HOLD_SECONDS } from "./constants";
import {
  normalisePhone,
  screenApplicationText,
  type ScreenInput,
  type ScreenResult,
} from "./screen";
import { getAffiliateSettings } from "./settings";

export type { ScreenInput, ScreenResult } from "./screen";
export { screenApplicationText } from "./screen";

/**
 * Applications from one connection, inside this window, before the rest are
 * referred.
 *
 * Three, not one. A household, a campus hostel, a shared office and a mobile
 * carrier's NAT all put genuine unrelated applicants behind one address, and
 * referring the second of them would make the common case the broken one. By
 * the fourth in a day, the likelier explanation is one person.
 */
const VELOCITY_LIMIT = 3;
const VELOCITY_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Automated affiliate approval.
 * ============================================================================
 *
 * WHY THIS IS NOT A CRON JOB
 *
 * The obvious shape for "approve within five minutes" is a scheduled sweep.
 * It is the wrong shape here, for one hard reason and one good one:
 *
 *   - Vercel's Hobby plan allows a *single* cron invocation per day, and only
 *     on a daily schedule. A five-minute sweep is not purchasable at this tier,
 *     so a design that depends on one would silently never run in production —
 *     the worst possible failure for an approval queue.
 *   - Even where a five-minute cron is available, it is a five-minute *worst
 *     case* added to a decision that can be made instantly. A sweep that runs
 *     at 12:00 and 12:05 makes an applicant who registered at 12:00:01 wait
 *     almost the whole window for a verdict that was already computable.
 *
 * So the decision is made on the request path instead, at the three moments
 * where it is both free and timely:
 *
 *   1. REGISTRATION — the main path. A clean application is approved inside
 *      the same request, before the response is written. Nought minutes.
 *   2. SIGN-IN and the STATUS SCREEN — a held or missed application is
 *      resolved the moment its owner looks at it. Someone refreshing the
 *      "awaiting review" page is, in effect, running the sweep themselves,
 *      and gets the answer in the same render.
 *   3. THE SWEEP ENDPOINT — `/api/affiliate/auto-approve`, for applications
 *      nobody has come back for. A backstop, not the mechanism, so it may be
 *      called daily, every five minutes, or never without changing the time
 *      any actual applicant waits.
 *
 * The ceiling is therefore structural: a clean application is approved in the
 * registration request, and the only thing that can delay it is the hold
 * window, which this module clamps to five minutes (`AUTO_APPROVE_MAX_HOLD_
 * SECONDS`). There is no configuration in which a clean applicant waits
 * longer than that and then has to wait for a scheduler as well.
 *
 * WHAT IS NOT AUTOMATED
 *
 * Approval, not judgement. An application that trips any check below stays
 * `pending` with the reasons written into `admin_note`, so the human queue
 * contains only the applications that actually need a human. Automating the
 * clean cases is what makes the remaining ones get read properly.
 *
 * An automated approval is identifiable forever after: `reviewed_at` is set
 * and `reviewed_by` is null, which no human approval can produce.
 */

/**
 * The full screen: the text checks, plus the two that need the database.
 *
 * `selfId` excludes the applicant's own row, so this is safe to run both
 * before an insert (no row yet) and after one (the row exists and must not
 * count itself as a duplicate).
 */
export async function screenApplication(
  input: ScreenInput & { signupIpHash?: string | null },
  selfId?: string,
): Promise<ScreenResult> {
  const result = screenApplicationText(input);
  const reasons = [...result.reasons];

  const notSelf = selfId ? ne(affiliates.id, selfId) : undefined;

  /* 5. One person, one account — clause 1 of the terms. ------------------- */
  const phone = normalisePhone(input.phone);

  if (phone) {
    const [dupe] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(affiliates)
      .where(
        and(
          // Compare on the last 10 digits at the database, so `+2348031234567`
          // and `08031234567` are recognised as the same number. The table is
          // small and this runs once per registration, so a sequential scan
          // here is cheaper than carrying a second normalised column.
          sql`right(regexp_replace(coalesce(${affiliates.phone}, ''), '\\D', '', 'g'), 10) = ${phone}`,
          notSelf,
        ),
      );

    if ((dupe?.n ?? 0) > 0) {
      reasons.push("Another affiliate account already uses this phone number.");
    }
  }

  /* 6. Application velocity from one connection. -------------------------- */
  if (input.signupIpHash) {
    const [recent] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(affiliates)
      .where(
        and(
          eq(affiliates.signupIpHash, input.signupIpHash),
          isNotNull(affiliates.createdAt),
          gte(affiliates.createdAt, new Date(Date.now() - VELOCITY_WINDOW_MS)),
          notSelf,
        ),
      );

    if ((recent?.n ?? 0) >= VELOCITY_LIMIT) {
      reasons.push(
        `${recent!.n} other applications arrived from this connection in the last 24 hours.`,
      );
    }
  }

  return { decision: reasons.length === 0 ? "approve" : "refer", reasons };
}

/* -------------------------------------------------------------------------- */
/*  The decision                                                             */
/* -------------------------------------------------------------------------- */

/** How long a clean application waits, clamped to the five-minute ceiling. */
export async function holdSeconds(): Promise<number> {
  const { autoApproveHoldSeconds } = await getAffiliateSettings();
  return Math.min(Math.max(autoApproveHoldSeconds, 0), AUTO_APPROVE_MAX_HOLD_SECONDS);
}

export type AutoApproveOutcome =
  /** Approved just now, by this call. */
  | { outcome: "approved"; referralCode: string }
  /**
   * Clean, but the hold window has not elapsed. `readyAt` is when it will,
   * and `readyInSeconds` is that same instant as a duration, measured here so
   * no caller has to read the clock. A React server component that called
   * `Date.now()` itself would be reaching for an impure value during a render.
   */
  | { outcome: "held"; readyAt: Date; readyInSeconds: number; seconds: number }
  /** Needs a human. The reasons are already written to `admin_note`. */
  | { outcome: "referred"; reasons: string[] }
  /** Nothing to do: not pending any more, or the feature is switched off. */
  | { outcome: "skipped"; why: "not-pending" | "disabled" | "gone" };

/**
 * Screens one pending affiliate and approves them if they pass.
 *
 * Safe to call from anywhere, as often as you like: it reads the row inside
 * the same statement that updates it, and the update's `WHERE` requires the
 * status still to be `pending`. Two concurrent calls therefore produce one
 * approval and one `skipped`, and a human who approved or rejected in the
 * meantime always wins — the automation can never reverse a human decision.
 */
export async function autoApproveAffiliate(affiliateId: string): Promise<AutoApproveOutcome> {
  const settings = await getAffiliateSettings();
  if (!settings.autoApproveAffiliates) return { outcome: "skipped", why: "disabled" };

  const [row] = await db
    .select({
      id: affiliates.id,
      name: affiliates.name,
      email: affiliates.email,
      phone: affiliates.phone,
      status: affiliates.status,
      audience: affiliates.audience,
      promotionPlan: affiliates.promotionPlan,
      website: affiliates.website,
      signupIpHash: affiliates.signupIpHash,
      referralCode: affiliates.referralCode,
      adminNote: affiliates.adminNote,
      createdAt: affiliates.createdAt,
    })
    .from(affiliates)
    .where(eq(affiliates.id, affiliateId))
    .limit(1);

  if (!row) return { outcome: "skipped", why: "gone" };
  if (row.status !== "pending") return { outcome: "skipped", why: "not-pending" };

  const screened = await screenApplication(row, row.id);

  if (screened.decision === "refer") {
    await recordReferral(row.id, row.referralCode, row.email, row.adminNote, screened.reasons);
    return { outcome: "referred", reasons: screened.reasons };
  }

  /* The hold window. ------------------------------------------------------ */
  const hold = Math.min(
    Math.max(settings.autoApproveHoldSeconds, 0),
    AUTO_APPROVE_MAX_HOLD_SECONDS,
  );

  if (hold > 0) {
    const now = Date.now();
    const createdAt = row.createdAt ?? new Date(now);
    const readyAt = new Date(createdAt.getTime() + hold * 1000);

    if (readyAt.getTime() > now) {
      return {
        outcome: "held",
        readyAt,
        readyInSeconds: Math.max(0, Math.round((readyAt.getTime() - now) / 1000)),
        seconds: hold,
      };
    }
  }

  /**
   * Approve.
   *
   * `reviewedBy` stays null while `reviewedAt` is set: together those two mean
   * "the system decided this", which is a state no human approval can produce,
   * so the admin screens can label it without a dedicated column.
   *
   * The `status = 'pending'` predicate is the concurrency guard described
   * above. `returning()` being empty means somebody else got there first.
   */
  const [updated] = await db
    .update(affiliates)
    .set({
      status: "approved",
      statusReason: null,
      reviewedBy: null,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(affiliates.id, row.id), eq(affiliates.status, "pending")))
    .returning({ id: affiliates.id, referralCode: affiliates.referralCode });

  if (!updated) return { outcome: "skipped", why: "not-pending" };

  await log(
    "auto-approved an affiliate",
    row.id,
    `${row.referralCode} · ${row.email} · passed every automated check`,
  );

  return { outcome: "approved", referralCode: updated.referralCode };
}

/**
 * Leaves a referred application pending, with the reasons on it.
 *
 * The reasons go under a fence, and any previous automated block is replaced
 * rather than appended, so re-screening never accumulates duplicate notes —
 * while anything a human typed outside the fence survives untouched.
 *
 * IDEMPOTENT, WHICH IT HAS TO BE
 *
 * The status screen re-screens on every render, so a referred applicant
 * reloading the page runs this repeatedly with an unchanged verdict. If that
 * wrote every time, one person pressing refresh would fill the activity feed
 * with identical lines and make the real review queue unreadable. So the
 * reasons are compared with what is already stored, and an unchanged verdict
 * writes nothing at all: no UPDATE, no log line.
 *
 * The timestamp is deliberately NOT part of that comparison. Including it
 * would make every block differ from the last and defeat the check entirely;
 * what a reviewer needs to know is when the reasons first appeared, not when
 * they were last recomputed.
 */
const NOTE_START = "<!-- automated-screen -->";
const NOTE_END = "<!-- /automated-screen -->";

async function recordReferral(
  affiliateId: string,
  referralCode: string,
  email: string,
  existingNote: string | null,
  reasons: string[],
): Promise<void> {
  const block = [
    NOTE_START,
    `Held for manual review by the automated screen on ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC:`,
    ...reasons.map((r) => `  • ${r}`),
    NOTE_END,
  ].join("\n");

  const previous = existingNote ?? "";
  const start = previous.indexOf(NOTE_START);
  const end = previous.indexOf(NOTE_END);
  const hadBlock = start !== -1 && end > start;

  /**
   * Nothing to do when the verdict has not moved.
   *
   * Compared on the bullet lines alone, so the stored block's own timestamp
   * cannot make an unchanged verdict look like a new one.
   */
  if (hadBlock) {
    const bullets = (text: string) =>
      text
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.startsWith("•"))
        .join("\n");

    if (bullets(previous.slice(start, end)) === bullets(block)) return;
  }

  const note = hadBlock
    ? `${previous.slice(0, start)}${block}${previous.slice(end + NOTE_END.length)}`.trim()
    : [previous.trim(), block].filter(Boolean).join("\n\n");

  await db
    .update(affiliates)
    .set({ adminNote: note.slice(0, 4000), updatedAt: new Date() })
    .where(and(eq(affiliates.id, affiliateId), eq(affiliates.status, "pending")));

  await log(
    "referred an affiliate for review",
    affiliateId,
    `${referralCode} · ${email} · ${reasons.join(" ").slice(0, 200)}`,
  );
}

/**
 * An activity-log line with no user against it.
 *
 * `user_id` is nullable and already means "no staff member did this" elsewhere
 * in the table (a deleted account sets it null), so a null here reads
 * correctly in the admin feed: the action names the system as its actor.
 *
 * Failures are swallowed. The log is a record of a decision, not part of it —
 * an approval that succeeded must not be reported as failed because its audit
 * line could not be written.
 */
async function log(action: string, affiliateId: string, detail: string): Promise<void> {
  try {
    await db.insert(activityLog).values({
      userId: null,
      action,
      entityType: "affiliate",
      entityId: affiliateId,
      detail,
    });
  } catch (error) {
    console.error("[affiliate] could not write the auto-approval log line:", error);
  }
}

/* -------------------------------------------------------------------------- */
/*  The sweep                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Screens every pending application, oldest first.
 *
 * The backstop described at the top of this file — for applications whose
 * owner has not come back to look. Bounded, because an unbounded sweep on a
 * serverless host is a request that eventually exceeds its own time limit and
 * leaves half the queue unprocessed with nothing to say which half.
 */
export async function sweepPendingAffiliates(
  limit = 50,
): Promise<{ approved: number; held: number; referred: number; scanned: number }> {
  const { autoApproveAffiliates } = await getAffiliateSettings();
  if (!autoApproveAffiliates) return { approved: 0, held: 0, referred: 0, scanned: 0 };

  const rows = await db
    .select({ id: affiliates.id })
    .from(affiliates)
    .where(eq(affiliates.status, "pending"))
    .orderBy(affiliates.createdAt)
    .limit(Math.min(Math.max(limit, 1), 200));

  const tally = { approved: 0, held: 0, referred: 0, scanned: rows.length };

  // Sequentially, not with `Promise.all`. These run against one pooled
  // connection on a serverless instance, and fifty concurrent transactions
  // would exhaust the pool before they exhausted the queue.
  for (const { id } of rows) {
    try {
      const result = await autoApproveAffiliate(id);
      if (result.outcome === "approved") tally.approved += 1;
      else if (result.outcome === "held") tally.held += 1;
      else if (result.outcome === "referred") tally.referred += 1;
    } catch (error) {
      console.error(`[affiliate] auto-approval failed for ${id}:`, error);
    }
  }

  return tally;
}

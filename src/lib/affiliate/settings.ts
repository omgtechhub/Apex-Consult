import "server-only";

import { inArray, sql } from "drizzle-orm";

import { db } from "@/db";
import { affiliateSettings } from "@/db/schema";

import {
  ATTRIBUTION_DAYS,
  AUTO_APPROVE_MAX_HOLD_SECONDS,
  DEFAULT_COMMISSION_BPS,
  MAX_COMMISSION_BPS,
  MIN_COMMISSION_BPS,
  MIN_WITHDRAWAL_SUBUNIT,
} from "./constants";

/**
 * Programme settings, with the defaults they fall back to.
 * ----------------------------------------------------------------------------
 * Every knob an admin can turn without a deploy. The table may be completely
 * empty — and is, until someone changes something — so each read falls back to
 * the compiled-in default from `constants.ts`. That is what makes the module
 * work the moment the tables exist, with no seeding step to forget.
 *
 * CACHING
 *
 * These are read on the hot path: every referral landing needs the attribution
 * window, every commission needs the default rate. A query per read would add
 * a round trip to each, so values are held in a short-lived process cache.
 *
 * 60 seconds, and deliberately not longer. An admin who changes the commission
 * rate expects the next payment to use it, and a minute is within the time it
 * takes to go and check. It is also deliberately not a `revalidateTag` cache:
 * this is read from route handlers and from `settlePayment()`, which run
 * outside Next's render cache entirely.
 *
 * On a serverless host each instance keeps its own copy, so a change can take
 * up to a minute to appear everywhere. For a rate that changes a few times a
 * year, that is the right trade against a query on every payment.
 */

type SettingKey =
  | "default_commission_bps"
  | "min_withdrawal_subunit"
  | "attribution_days"
  | "auto_approve_commissions"
  | "auto_approve_affiliates"
  | "auto_approve_hold_seconds";

type Settings = {
  defaultCommissionBps: number;
  minWithdrawalSubunit: number;
  attributionDays: number;
  /**
   * When true, a commission is credited to the ledger the moment its payment
   * verifies, with no human step. Off by default: the brief asks for a pending
   * state and administrator verification, and an auto-approving programme has
   * no point at which fraud can be caught before it is withdrawable.
   */
  autoApproveCommissions: boolean;
  /**
   * When true, a clean application is approved by the automated screen rather
   * than by a person. On by default, which is the opposite of
   * `autoApproveCommissions` and deliberately so: approving an *application*
   * grants a tracking link, and a link earns nothing until a real payment
   * clears a check that is still manual. Approving a *commission* releases
   * money. Only one of those is safe to automate.
   *
   * Applications that fail the screen stay pending for a human either way —
   * see `./auto-approve.ts`.
   */
  autoApproveAffiliates: boolean;
  /**
   * A cooling-off window before a clean application is approved, in seconds.
   * Zero approves inside the registration request. Clamped on read to
   * `AUTO_APPROVE_MAX_HOLD_SECONDS`, so no stored value can make an applicant
   * wait longer than the five minutes the programme promises.
   */
  autoApproveHoldSeconds: number;
};

const DEFAULTS: Settings = {
  defaultCommissionBps: DEFAULT_COMMISSION_BPS,
  minWithdrawalSubunit: MIN_WITHDRAWAL_SUBUNIT,
  attributionDays: ATTRIBUTION_DAYS,
  autoApproveCommissions: false,
  autoApproveAffiliates: true,
  autoApproveHoldSeconds: 0,
};

const KEYS: SettingKey[] = [
  "default_commission_bps",
  "min_withdrawal_subunit",
  "attribution_days",
  "auto_approve_commissions",
  "auto_approve_affiliates",
  "auto_approve_hold_seconds",
];

const CACHE_MS = 60_000;

/**
 * Held on `globalThis` rather than in a module-level `let`.
 *
 * Next's dev server re-evaluates modules on every edit, which would reset a
 * module-level cache constantly and hide any caching bug until production.
 * This is the same pattern `src/db/index.ts` uses for the connection pool.
 */
const globalForSettings = globalThis as typeof globalThis & {
  __altivanceAffiliateSettings?: { at: number; value: Settings };
};

/** Parses a stored string, falling back to the default on anything unusable. */
function toInt(raw: string | undefined, fallback: number, min: number, max: number) {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) return fallback;
  return n;
}

export async function getAffiliateSettings(): Promise<Settings> {
  const cached = globalForSettings.__altivanceAffiliateSettings;
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;

  let rows: { key: string; value: string }[] = [];

  try {
    rows = await db
      .select({ key: affiliateSettings.key, value: affiliateSettings.value })
      .from(affiliateSettings)
      .where(inArray(affiliateSettings.key, KEYS));
  } catch (error) {
    // The table may not exist yet — the migration has not been run. Falling
    // back to defaults means the public pages still render rather than 500ing
    // on an unconfigured install, and the admin screen reports the real cause.
    console.error("[affiliate] could not read programme settings:", error);
    return DEFAULTS;
  }

  const map = new Map(rows.map((r) => [r.key, r.value]));

  const value: Settings = {
    defaultCommissionBps: toInt(
      map.get("default_commission_bps"),
      DEFAULTS.defaultCommissionBps,
      MIN_COMMISSION_BPS,
      MAX_COMMISSION_BPS,
    ),
    minWithdrawalSubunit: toInt(
      map.get("min_withdrawal_subunit"),
      DEFAULTS.minWithdrawalSubunit,
      100_00,
      100_000_00,
    ),
    attributionDays: toInt(map.get("attribution_days"), DEFAULTS.attributionDays, 1, 365),
    autoApproveCommissions: map.get("auto_approve_commissions") === "true",
    /**
     * Absent means ON, which is why this reads `!== "false"` rather than
     * `=== "true"`. The settings table is empty until someone saves the form,
     * and an unconfigured install should behave like the documented default
     * instead of quietly queueing every application for a human who has not
     * been told there is a queue.
     */
    autoApproveAffiliates: map.get("auto_approve_affiliates") !== "false",
    autoApproveHoldSeconds: toInt(
      map.get("auto_approve_hold_seconds"),
      DEFAULTS.autoApproveHoldSeconds,
      0,
      AUTO_APPROVE_MAX_HOLD_SECONDS,
    ),
  };

  globalForSettings.__altivanceAffiliateSettings = { at: Date.now(), value };
  return value;
}

/**
 * Writes one setting and drops the cache in this process.
 *
 * `onConflictDoUpdate` rather than a read-then-write: two admins saving the
 * settings form at once must not produce a duplicate-key error, and the last
 * write winning is the correct behaviour for a single-value knob.
 */
export async function setAffiliateSetting(
  key: SettingKey,
  value: string,
  updatedBy: string | null,
): Promise<void> {
  await db
    .insert(affiliateSettings)
    .values({ key, value, updatedBy, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: affiliateSettings.key,
      set: { value, updatedBy, updatedAt: new Date() },
    });

  globalForSettings.__altivanceAffiliateSettings = undefined;
}

/** For the admin screen: the raw rows, so it can show who changed what, when. */
export async function listAffiliateSettings() {
  return db
    .select({
      key: affiliateSettings.key,
      value: affiliateSettings.value,
      updatedAt: affiliateSettings.updatedAt,
      updatedBy: affiliateSettings.updatedBy,
    })
    .from(affiliateSettings)
    .orderBy(sql`${affiliateSettings.key}`);
}

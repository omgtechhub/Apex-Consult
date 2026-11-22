/**
 * A read-only snapshot of the affiliate programme.
 *
 *   node scripts/affiliate-status.mjs
 *
 * Writes nothing. Useful for confirming a deployment is wired up, for checking
 * that a test run cleaned up after itself, and for answering "is anything
 * waiting for me?" without opening the admin area.
 */
import pg from "pg";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes("sslmode=disable")
    ? false
    : { rejectUnauthorized: false },
});

const naira = (kobo) => `₦${((kobo ?? 0) / 100).toLocaleString("en-NG")}`;

async function main() {
  await client.connect();

  const host = (() => {
    try {
      return new URL(process.env.DATABASE_URL).host;
    } catch {
      return "(unparseable DATABASE_URL)";
    }
  })();

  console.log(`\nAffiliate programme status`);
  console.log(`Database: ${host}\n`);

  const { rows: counts } = await client.query(`
    SELECT
      (SELECT COUNT(*) FROM affiliates)::int                                       AS affiliates,
      (SELECT COUNT(*) FROM affiliates WHERE status='pending')::int                AS pending_applications,
      (SELECT COUNT(*) FROM affiliates WHERE status='approved')::int               AS approved,
      (SELECT COUNT(*) FROM affiliates WHERE status='suspended')::int              AS suspended,
      (SELECT COUNT(*) FROM referral_clicks)::int                                  AS clicks,
      (SELECT COUNT(*) FROM referral_attributions)::int                            AS referrals,
      (SELECT COUNT(*) FROM referral_attributions WHERE converted_at IS NOT NULL)::int AS conversions,
      (SELECT COUNT(*) FROM affiliate_commissions)::int                            AS commissions,
      (SELECT COUNT(*) FROM affiliate_withdrawals WHERE status='requested')::int   AS payouts_to_review,
      (SELECT COUNT(*) FROM payments WHERE provider='offline' AND status='pending')::int AS offline_to_verify
  `);

  const c = counts[0];

  console.log(`  Affiliates            ${c.affiliates}  (${c.approved} approved, ${c.pending_applications} pending, ${c.suspended} suspended)`);
  console.log(`  Referral clicks       ${c.clicks}`);
  console.log(`  Referred people       ${c.referrals}  (${c.conversions} converted)`);
  console.log(`  Commissions           ${c.commissions}`);

  const { rows: money } = await client.query(`
    SELECT
      COALESCE((SELECT SUM(amount_subunit) FROM affiliate_commissions WHERE status='pending'),0)::int  AS pending,
      COALESCE((SELECT SUM(amount_subunit) FROM affiliate_commissions WHERE status='approved'),0)::int AS approved,
      COALESCE((SELECT SUM(amount_subunit) FROM affiliate_commissions WHERE status='paid'),0)::int     AS paid,
      COALESCE((SELECT SUM(amount_subunit) FROM affiliate_commissions WHERE status='reversed'),0)::int AS reversed,
      COALESCE((SELECT SUM(amount_subunit) FROM affiliate_ledger),0)::int                              AS outstanding
  `);

  const m = money[0];

  console.log(`\n  Commission pending    ${naira(m.pending)}`);
  console.log(`  Commission available  ${naira(m.approved)}`);
  console.log(`  Commission paid       ${naira(m.paid)}`);
  console.log(`  Commission reversed   ${naira(m.reversed)}`);
  console.log(`  Owed to affiliates    ${naira(m.outstanding)}   (ledger total)`);

  if (c.payouts_to_review > 0 || c.pending_applications > 0 || c.offline_to_verify > 0) {
    console.log(`\n  Waiting for an administrator:`);
    if (c.pending_applications > 0) console.log(`    ${c.pending_applications} application(s) to review`);
    if (c.offline_to_verify > 0) console.log(`    ${c.offline_to_verify} offline payment(s) to verify`);
    if (c.payouts_to_review > 0) console.log(`    ${c.payouts_to_review} withdrawal(s) to approve`);
  }

  /**
   * The one invariant worth checking automatically: no affiliate should have a
   * negative balance in normal operation. It can legitimately go negative when
   * a commission is reversed after being paid out, so this reports rather than
   * fails — but it is always worth a look.
   */
  const { rows: negative } = await client.query(`
    SELECT a.name, a.referral_code, SUM(l.amount_subunit)::int AS total
    FROM affiliate_ledger l
    JOIN affiliates a ON a.id = l.affiliate_id
    GROUP BY a.id, a.name, a.referral_code
    HAVING SUM(l.amount_subunit) < 0
  `);

  if (negative.length > 0) {
    console.log(`\n  Negative balances (overpaid, usually a reversal after a payout):`);
    for (const row of negative) {
      console.log(`    ${row.name} (${row.referral_code}): ${naira(row.total)}`);
    }
  }

  /** Settings that are actually stored, as opposed to falling back to defaults. */
  const { rows: settings } = await client.query(
    `SELECT key, value FROM affiliate_settings ORDER BY key`,
  );

  console.log(`\n  Settings:`);
  if (settings.length === 0) {
    console.log(`    none stored — compiled-in defaults are in effect`);
  } else {
    for (const row of settings) console.log(`    ${row.key} = ${row.value}`);
  }

  console.log("");
}

main()
  .catch((error) => {
    console.error(`\n${error.message}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end().catch(() => {});
  });

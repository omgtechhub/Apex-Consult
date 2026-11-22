/**
 * Applies the affiliate programme migration.
 *
 *   node scripts/migrate-affiliates.mjs           apply
 *   node scripts/migrate-affiliates.mjs --check   report only, change nothing
 *
 * WHY A SCRIPT RATHER THAN `drizzle-kit push`
 *
 * `push` diffs the live database against src/db/schema.ts and generates
 * whatever statements it decides close the gap. On an empty database that is
 * fine. On a database holding real payments it is not the right instrument: the
 * diff can conclude that a column needs recreating, and there is no review step
 * between that conclusion and the DROP.
 *
 * This script runs one reviewed SQL file, inside ONE transaction, and prints
 * what it found. If any statement fails, the transaction rolls back and the
 * database is exactly as it was — there is no half-migrated state to unpick.
 *
 * The SQL itself is idempotent (`IF NOT EXISTS` throughout), so re-running
 * this is safe and is the normal way to bring a second environment up to date.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";
import { config as loadEnv } from "dotenv";

// Same order as drizzle.config.ts and scripts/create-staff.mjs: .env.local
// first, then .env. An already-exported shell variable still wins.
loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

const here = dirname(fileURLToPath(import.meta.url));
const SQL_FILE = join(here, "..", "drizzle", "0001_affiliate_programme.sql");

const checkOnly = process.argv.includes("--check");

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Add it to .env.local — see README-ADMIN.md.");
  process.exit(1);
}

/** The tables this migration is responsible for. */
const TABLES = [
  "affiliates",
  "affiliate_sessions",
  "referral_clicks",
  "referral_attributions",
  "affiliate_commissions",
  "affiliate_withdrawals",
  "affiliate_ledger",
  "affiliate_settings",
];

/** The columns it adds to the existing payments table. */
const PAYMENT_COLUMNS = [
  "affiliate_id",
  "referral_attribution_id",
  "attribution_source",
  "offline_method",
  "evidence_ref",
  "recorded_by",
  "verified_by",
  "verified_at",
  "refunded_at",
  "refunded_amount_subunit",
  "refund_reason",
];

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  // Neon and most hosted Postgres require TLS. `rejectUnauthorized: false`
  // matches what the connection string's `sslmode=require` already asks for.
  ssl: process.env.DATABASE_URL.includes("sslmode=disable")
    ? false
    : { rejectUnauthorized: false },
});

async function tableExists(name) {
  const { rows } = await client.query(
    `SELECT to_regclass($1) IS NOT NULL AS present`,
    [`public.${name}`],
  );
  return rows[0]?.present === true;
}

async function columnExists(table, column) {
  const { rows } = await client.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
    [table, column],
  );
  return rows.length > 0;
}

async function report(label) {
  console.log(`\n  ${label}`);
  console.log("  " + "-".repeat(label.length));

  for (const table of TABLES) {
    const present = await tableExists(table);
    console.log(`  ${present ? "present" : "MISSING"}  ${table}`);
  }

  const paymentsPresent = await tableExists("payments");

  if (!paymentsPresent) {
    console.log("\n  MISSING  payments — run `npx drizzle-kit push` first.");
    return false;
  }

  let allColumns = true;
  for (const column of PAYMENT_COLUMNS) {
    const present = await columnExists("payments", column);
    if (!present) allColumns = false;
    console.log(`  ${present ? "present" : "MISSING"}  payments.${column}`);
  }

  return allColumns;
}

async function main() {
  await client.connect();

  // Mask the credential before printing anything.
  const host = (() => {
    try {
      return new URL(process.env.DATABASE_URL).host;
    } catch {
      return "(unparseable DATABASE_URL)";
    }
  })();

  console.log(`\nAffiliate programme migration`);
  console.log(`Database: ${host}`);

  await report("Before");

  if (checkOnly) {
    console.log("\n--check: nothing was changed.\n");
    return;
  }

  /**
   * The `payments` table must already exist — this migration adds columns to
   * it. Checked explicitly so a fresh database gets a useful instruction
   * rather than a raw Postgres error about a relation that does not exist.
   */
  if (!(await tableExists("payments"))) {
    throw new Error(
      "The `payments` table does not exist. Run `npx drizzle-kit push` to create the base schema first.",
    );
  }

  const sql = await readFile(SQL_FILE, "utf8");

  console.log(`\nApplying ${SQL_FILE.split(/[\\/]/).pop()} …`);

  /**
   * One transaction for the whole file.
   *
   * Postgres supports transactional DDL, which most databases do not. It means
   * a failure on the twentieth statement rolls back the first nineteen, so this
   * migration either happens completely or not at all. There is no partially
   * migrated state for anyone to debug.
   */
  try {
    await client.query("BEGIN");
    await client.query(sql);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("\nMigration FAILED and was rolled back. Nothing was changed.");
    throw error;
  }

  const ok = await report("After");

  /**
   * Seed the two settings an operator is most likely to want to see and
   * change, so the admin screen shows real rows rather than implicit
   * defaults. `ON CONFLICT DO NOTHING` so a re-run never overwrites a rate an
   * admin has already changed — which is the one way this script could
   * actually damage something.
   */
  await client.query(
    `INSERT INTO affiliate_settings (key, value) VALUES
       ('default_commission_bps', '1000'),
       ('min_withdrawal_subunit', '500000'),
       ('attribution_days', '30'),
       ('auto_approve_commissions', 'false')
     ON CONFLICT (key) DO NOTHING`,
  );

  console.log(
    ok
      ? "\nDone. The affiliate programme is ready — default commission 10%, 30-day attribution, ₦5,000 minimum withdrawal.\n"
      : "\nDone, but some objects are still missing. Check the output above.\n",
  );
}

main()
  .catch((error) => {
    console.error(`\n${error.message}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end().catch(() => {});
  });

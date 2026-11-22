/**
 * Applies the automated-approval migration.
 *
 *   node scripts/migrate-auto-approval.mjs           apply
 *   node scripts/migrate-auto-approval.mjs --check   report only, change nothing
 *
 * Same shape as scripts/migrate-affiliates.mjs, and for the same reasons: one
 * reviewed SQL file, inside one transaction, with a report either side. The
 * SQL is idempotent, so re-running this is how a second environment is brought
 * up to date.
 *
 * Requires 0001 to have been applied — it adds a column to `affiliates` and
 * seeds rows into `affiliate_settings`, and says so rather than emitting a raw
 * Postgres error about a relation that does not exist.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

const here = dirname(fileURLToPath(import.meta.url));
const SQL_FILE = join(here, "..", "drizzle", "0002_affiliate_auto_approval.sql");

const checkOnly = process.argv.includes("--check");

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Add it to .env.local — see README-AFFILIATES.md.");
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes("sslmode=disable")
    ? false
    : { rejectUnauthorized: false },
});

async function columnExists(table, column) {
  const { rows } = await client.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
    [table, column],
  );
  return rows.length > 0;
}

async function indexExists(name) {
  const { rows } = await client.query(
    `SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = $1`,
    [name],
  );
  return rows.length > 0;
}

async function settingValue(key) {
  const { rows } = await client.query(
    `SELECT value FROM affiliate_settings WHERE key = $1`,
    [key],
  );
  return rows[0]?.value ?? null;
}

async function report(label) {
  console.log(`\n  ${label}`);
  console.log("  " + "-".repeat(label.length));

  const checks = [
    ["affiliates.signup_ip_hash", await columnExists("affiliates", "signup_ip_hash")],
    ["index affiliates_signup_ip_idx", await indexExists("affiliates_signup_ip_idx")],
    ["index affiliates_status_created_idx", await indexExists("affiliates_status_created_idx")],
  ];

  let all = true;
  for (const [name, present] of checks) {
    if (!present) all = false;
    console.log(`  ${present ? "present" : "MISSING"}  ${name}`);
  }

  for (const key of ["auto_approve_affiliates", "auto_approve_hold_seconds"]) {
    const value = await settingValue(key);
    console.log(`  ${value === null ? "unset  " : "set    "}  ${key}${value === null ? "" : ` = ${value}`}`);
  }

  return all;
}

async function main() {
  await client.connect();

  const host = (() => {
    try {
      return new URL(process.env.DATABASE_URL).host;
    } catch {
      return "(unparseable DATABASE_URL)";
    }
  })();

  console.log(`\nAutomated affiliate approval migration`);
  console.log(`Database: ${host}`);

  const { rows } = await client.query(`SELECT to_regclass('public.affiliates') IS NOT NULL AS present`);

  if (rows[0]?.present !== true) {
    throw new Error(
      "The `affiliates` table does not exist. Run `npm run affiliates:migrate` first.",
    );
  }

  await report("Before");

  if (checkOnly) {
    console.log("\n--check: nothing was changed.\n");
    return;
  }

  const sql = await readFile(SQL_FILE, "utf8");

  console.log(`\nApplying ${SQL_FILE.split(/[\\/]/).pop()} …`);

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

  console.log(
    ok
      ? "\nDone. Clean applications are now approved automatically, with no hold.\n"
      : "\nDone, but some objects are still missing. Check the output above.\n",
  );
}

main()
  .catch((error) => {
    console.error(`\n${error.message}\n`);
    process.exitCode = 1;
  })
  .finally(() => client.end());

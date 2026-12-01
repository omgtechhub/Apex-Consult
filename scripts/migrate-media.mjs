/**
 * Applies the media-library migration.
 *
 *   node scripts/migrate-media.mjs           apply
 *   node scripts/migrate-media.mjs --check   report only, change nothing
 *
 * Same shape as scripts/migrate-affiliates.mjs, and for the same reason: one
 * reviewed SQL file inside ONE transaction, rather than letting `drizzle-kit
 * push` decide for itself what closes the gap between the live database and
 * src/db/schema.ts. A diff that concludes a column needs recreating has no
 * review step before the DROP, and this database holds real payment history.
 *
 * The SQL is idempotent, so running this against an already-migrated database
 * reports "present" for everything and changes nothing.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";
import { config as loadEnv } from "dotenv";

// Same order as drizzle.config.ts and the other migration scripts: .env.local
// first, then .env. An already-exported shell variable still wins.
loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

const here = dirname(fileURLToPath(import.meta.url));
const SQL_FILE = join(here, "..", "drizzle", "0003_media_library.sql");

const checkOnly = process.argv.includes("--check");

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Add it to .env.local — see README-ADMIN.md.");
  process.exit(1);
}

const COLUMNS = [
  "id",
  "filename",
  "mime_type",
  "width",
  "height",
  "size",
  "original_size",
  "blur_data_url",
  "data",
  "uploaded_by",
  "created_at",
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
  const { rows } = await client.query(`SELECT to_regclass($1) IS NOT NULL AS present`, [
    `public.${name}`,
  ]);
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

  const present = await tableExists("media");
  console.log(`  ${present ? "present" : "MISSING"}  media`);
  if (!present) return false;

  let complete = true;
  for (const column of COLUMNS) {
    const has = await columnExists("media", column);
    if (!has) complete = false;
    console.log(`  ${has ? "present" : "MISSING"}  media.${column}`);
  }
  return complete;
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
  console.log(`\n  Database: ${host}`);

  const before = await report("Before");

  if (checkOnly) {
    console.log(
      before
        ? "\n  Nothing to do — the media table is already in place.\n"
        : "\n  Migration has NOT been applied. Run: npm run media:migrate\n",
    );
    await client.end();
    process.exit(before ? 0 : 1);
  }

  if (before) {
    console.log("\n  Already applied. Nothing to do.\n");
    await client.end();
    return;
  }

  const sql = await readFile(SQL_FILE, "utf8");

  // One transaction. A failure anywhere leaves the database exactly as it was,
  // with no half-migrated state to unpick by hand.
  try {
    await client.query("BEGIN");
    await client.query(sql);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("\n  Migration FAILED and was rolled back:\n");
    console.error(`  ${error.message}\n`);
    await client.end();
    process.exit(1);
  }

  await report("After");
  console.log("\n  Done.\n");
  await client.end();
}

main().catch(async (error) => {
  console.error(error);
  try {
    await client.end();
  } catch {
    /* already closed */
  }
  process.exit(1);
});

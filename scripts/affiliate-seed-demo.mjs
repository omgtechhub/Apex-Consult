/**
 * Seeds (or removes) a complete affiliate scenario for manual and UI testing.
 *
 *   node scripts/affiliate-seed-demo.mjs --yes      create
 *   node scripts/affiliate-seed-demo.mjs --remove   delete everything it made
 *
 * WHY THIS EXISTS
 *
 * The admin screens are driven by Server Actions — approving an affiliate,
 * approving a commission, verifying an offline payment, recording a payout.
 * Those cannot be exercised by an HTTP script (their action ids are
 * build-generated), so they are tested through the interface, which needs a
 * realistic scenario to act on: an application awaiting review, referrals,
 * commissions at several statuses, an offline payment to verify and a payout
 * to approve.
 *
 * SAFETY
 *
 * Every row carries the marker below. `--remove` deletes only rows carrying
 * it, and the affiliate delete cascades to its own clicks, attributions,
 * commissions, withdrawals and ledger entries. Nothing here can match a row it
 * did not create.
 *
 * It writes a plausible but obviously fake scenario — `@altivance-demo.invalid`
 * addresses, which cannot receive mail — so a seeded row can never be mistaken
 * for a real affiliate or a real payment.
 */
import { randomBytes, scrypt as scryptCb } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

const scrypt = promisify(scryptCb);

/** Fixed, so --remove finds what a previous --yes created. */
const MARKER = "affiliate-demo";
const DOMAIN = "altivance-demo.invalid";
const PASSWORD = "demo-affiliate-password";

const argv = process.argv.slice(2);
const remove = argv.includes("--remove");

if (!remove && !argv.includes("--yes")) {
  console.error(
    "\nThis writes demo rows to the database in DATABASE_URL.\n" +
      "  --yes      create the scenario\n" +
      "  --remove   delete it again\n",
  );
  process.exit(1);
}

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

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await scrypt(password, salt, 64);
  return `${salt}:${key.toString("hex")}`;
}

/**
 * Every statement goes through here so a failure names ITSELF.
 *
 * A bare `client.query` failure reports only Postgres own message — e.g.
 * "inconsistent types deduced for parameter $3" — with no indication of which
 * of two dozen statements produced it, which turns a one-line fix into a
 * bisect. Attaching the SQL to the error costs nothing in a seed script.
 */
const q = async (sql, params) => {
  try {
    return await client.query(sql, params);
  } catch (error) {
    error.message = `${error.message}

Statement:${sql}
Params: ${JSON.stringify(params)}`;
    throw error;
  }
};
const one = async (sql, params) => (await q(sql, params)).rows[0];

async function main() {
  await client.connect();

  if (remove) {
    const payments = await q(`DELETE FROM payments WHERE note = $1 RETURNING id`, [MARKER]);
    const affiliates = await q(`DELETE FROM affiliates WHERE email LIKE $1 RETURNING id`, [
      `%@${DOMAIN}`,
    ]);
    console.log(
      `\nRemoved ${affiliates.rowCount} demo affiliate(s) and ${payments.rowCount} demo payment(s).\n` +
        `Their clicks, attributions, commissions, withdrawals and ledger entries cascaded.\n`,
    );
    return;
  }

  /* ---- An affiliate awaiting review ------------------------------------- */

  const pending = await one(
    `INSERT INTO affiliates
       (name, email, password_hash, phone, referral_code, status, audience, promotion_plan, website, terms_accepted_at)
     VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8, now())
     ON CONFLICT (email) DO UPDATE SET status = 'pending'
     RETURNING id, referral_code`,
    [
      "Demo Pending Applicant",
      `pending@${DOMAIN}`,
      await hashPassword(PASSWORD),
      "08031110001",
      "ALT7K3Q",
      "Postgraduate researchers in my department, about 120 people, who regularly ask me about methodology and SPSS.",
      "A pinned post on my research blog and sharing the link in two WhatsApp study groups.",
      "instagram.com/demo-researcher",
    ],
  );

  /* ---- An approved affiliate with a full history ------------------------ */

  const active = await one(
    `INSERT INTO affiliates
       (name, email, password_hash, phone, referral_code, status, audience, promotion_plan,
        bank_name, bank_account_name, bank_account_number, terms_accepted_at)
     VALUES ($1,$2,$3,$4,$5,'approved',$6,$7,$8,$9,$10, now())
     ON CONFLICT (email) DO UPDATE SET status = 'approved'
     RETURNING id, referral_code`,
    [
      "Demo Active Affiliate",
      `active@${DOMAIN}`,
      await hashPassword(PASSWORD),
      "08031110002",
      "ALT9M2X",
      "Final-year undergraduates across three faculties.",
      "Word of mouth on campus and my student newsletter.",
      "Demo Bank",
      "Demo Active Affiliate",
      "0011223344",
    ],
  );

  console.log(`\nDemo affiliates`);
  console.log(`  pending@${DOMAIN}  code ${pending.referral_code}  (awaiting review)`);
  console.log(`  active@${DOMAIN}   code ${active.referral_code}  (approved, has history)`);
  console.log(`  password for both: ${PASSWORD}`);

  /* ---- Referrals, including a converted one ----------------------------- */

  const expires = new Date(Date.now() + 30 * 864e5);

  const converted = await one(
    `INSERT INTO referral_attributions
       (affiliate_id, visitor_token, enquiry_ref, expires_at, landing_path, click_count,
        client_name, client_email, client_phone, whatsapp_clicks, last_enquiry_at,
        last_enquiry_channel, status, converted_at)
     VALUES ($1,$2,$3,$4,'/pricing',4,$5,$6,$7,2, now(),'whatsapp','converted', now())
     ON CONFLICT (enquiry_ref) DO UPDATE SET expires_at = EXCLUDED.expires_at
     RETURNING id, enquiry_ref`,
    [
      active.id,
      `demo-visitor-converted-${MARKER}`,
      "ENQ-DEMO01",
      expires,
      "Demo Converted Client",
      `client1@${DOMAIN}`,
      "08039990001",
    ],
  );

  const live = await one(
    `INSERT INTO referral_attributions
       (affiliate_id, visitor_token, enquiry_ref, expires_at, landing_path, click_count,
        client_name, client_email, whatsapp_clicks, last_enquiry_at, last_enquiry_channel, status)
     VALUES ($1,$2,$3,$4,'/services/data-analysis',2,$5,$6,1, now(),'whatsapp','active')
     ON CONFLICT (enquiry_ref) DO UPDATE SET expires_at = EXCLUDED.expires_at
     RETURNING id, enquiry_ref`,
    [
      active.id,
      `demo-visitor-live-${MARKER}`,
      "ENQ-DEMO02",
      expires,
      "Demo Live Lead",
      `client2@${DOMAIN}`,
    ],
  );

  // A lead whose window has closed, so the dashboard has one of each state.
  await q(
    `INSERT INTO referral_attributions
       (affiliate_id, visitor_token, enquiry_ref, expires_at, landing_path, click_count, status)
     VALUES ($1,$2,$3, now() - interval '2 days','/',1,'active')
     ON CONFLICT (enquiry_ref) DO NOTHING`,
    [active.id, `demo-visitor-expired-${MARKER}`, "ENQ-DEMO03"],
  );

  /**
   * Clicks are only seeded on a FIRST run.
   *
   * `referral_clicks` has no natural unique key — a click is an event, and two
   * identical ones are legitimate — so there is no `ON CONFLICT` to lean on.
   * Without this guard, re-running the seed kept appending nine more clicks and
   * the demo dashboard drifted to 27, then 36, making the conversion rate look
   * wrong when it was the fixture that was wrong.
   */
  const existingClicks = await one(
    `SELECT COUNT(*)::int n FROM referral_clicks WHERE affiliate_id = $1`,
    [active.id],
  );

  for (let i = 0; existingClicks.n === 0 && i < 9; i += 1) {
    await q(
      `INSERT INTO referral_clicks
         (affiliate_id, referral_code, attribution_id, landing_path, referrer_host, is_unique, created_at)
       VALUES ($1,$2,$3,'/pricing',$4,$5, now() - ($6 || ' hours')::interval)`,
      [
        active.id,
        active.referral_code,
        i % 2 === 0 ? converted.id : live.id,
        i % 3 === 0 ? "instagram.com" : "wa.me",
        i < 3,
        String(i * 7),
      ],
    );
  }

  /* ---- Paystack payments, with commissions at two statuses -------------- */

  const instalments = [
    ["deposit", 7_500_000, "pending"],
    ["draft", 4_500_000, "approved"],
  ];

  for (const [milestone, amount, status] of instalments) {
    const payment = await one(
      `INSERT INTO payments
         (reference, provider, customer_name, customer_email, service, milestone,
          amount_subunit, currency, status, channel, paid_at, note,
          affiliate_id, referral_attribution_id, attribution_source)
       VALUES ($1,'paystack',$2,$3,'Data Analysis (SPSS/R)',$4,$5,'NGN','success','card', now(),$6,$7,$8,'cookie')
       ON CONFLICT (reference) DO UPDATE SET status = 'success'
       RETURNING id`,
      [
        `DEMO-${milestone.toUpperCase()}-001`,
        "Demo Converted Client",
        `client1@${DOMAIN}`,
        milestone,
        amount,
        MARKER,
        active.id,
        converted.id,
      ],
    );

    const commissionAmount = Math.floor((amount * 1000) / 10_000);

    const commission = await one(
      `INSERT INTO affiliate_commissions
         (affiliate_id, payment_id, attribution_id, rate_bps, eligible_amount_subunit,
          amount_subunit, currency, status, source, payment_reference, milestone,
          approved_at)
       VALUES ($1,$2,$3,1000,$4,$5,'NGN',$6,'paystack',$7,$8,$9)
       ON CONFLICT (payment_id) DO UPDATE SET status = EXCLUDED.status
       RETURNING id`,
      [
        active.id,
        payment.id,
        converted.id,
        amount,
        commissionAmount,
        status,
        `DEMO-${milestone.toUpperCase()}-001`,
        milestone,
        status === "approved" ? new Date() : null,
      ],
    );

    // Only an APPROVED commission credits the ledger — the same rule the
    // application enforces.
    if (status === "approved") {
      await q(
        `INSERT INTO affiliate_ledger
           (affiliate_id, entry_type, amount_subunit, source_type, source_id, note)
         SELECT $1,'commission',$2,'commission',$3::varchar,'Demo seed: approved commission'
         WHERE NOT EXISTS (
           SELECT 1 FROM affiliate_ledger
           WHERE source_type = 'commission' AND source_id = $3::varchar AND entry_type = 'commission'
         )`,
        [active.id, commissionAmount, commission.id],
      );
    }
  }

  /* ---- An offline payment awaiting verification ------------------------- */

  await q(
    `INSERT INTO payments
       (reference, provider, customer_name, customer_email, customer_phone, service, milestone,
        amount_subunit, currency, status, offline_method, evidence_ref, note,
        affiliate_id, referral_attribution_id, attribution_source)
     VALUES ($1,'offline',$2,$3,'08039990002','Research Assistance','deposit',
             600000,'NGN','pending','bank-transfer','Teller 889213',$4,$5,$6,'admin')
     ON CONFLICT (reference) DO NOTHING`,
    [
      "DEMO-OFFLINE-001",
      "Demo Live Lead",
      `client2@${DOMAIN}`,
      MARKER,
      active.id,
      live.id,
    ],
  );

  /* ---- A withdrawal awaiting approval ----------------------------------- */

  // Credit enough for a payout, then request one — hold included, exactly as
  // the application would record it.
  await q(
    `INSERT INTO affiliate_ledger
       (affiliate_id, entry_type, amount_subunit, source_type, source_id, note)
     SELECT $1,'commission',800000,'manual',$2::varchar,'Demo seed: opening balance'
     WHERE NOT EXISTS (
       SELECT 1 FROM affiliate_ledger WHERE source_type='manual' AND source_id=$2::varchar
     )`,
    [active.id, `${MARKER}-opening`],
  );

  const withdrawal = await one(
    `INSERT INTO affiliate_withdrawals
       (affiliate_id, amount_subunit, currency, status, bank_name, bank_account_name, bank_account_number, admin_note)
     SELECT $1, 600000, 'NGN', 'requested', 'Demo Bank', 'Demo Active Affiliate', '0011223344', $2
     WHERE NOT EXISTS (
       SELECT 1 FROM affiliate_withdrawals WHERE affiliate_id = $1 AND status IN ('requested','approved')
     )
     RETURNING id`,
    [active.id, MARKER],
  );

  if (withdrawal) {
    await q(
      `INSERT INTO affiliate_ledger
         (affiliate_id, entry_type, amount_subunit, source_type, source_id, note)
       VALUES ($1,'withdrawal-hold',-600000,'withdrawal',$2,'Demo seed: withdrawal requested')`,
      [active.id, withdrawal.id],
    );
  }

  const balance = await one(
    `SELECT COALESCE(SUM(amount_subunit),0)::int total FROM affiliate_ledger WHERE affiliate_id=$1`,
    [active.id],
  );

  console.log(`\nScenario ready`);
  console.log(`  1 application awaiting review`);
  console.log(`  3 referrals (converted, live, expired) and 9 clicks`);
  console.log(`  2 Paystack commissions (1 pending, 1 approved)`);
  console.log(`  1 offline payment awaiting verification (₦6,000)`);
  console.log(`  1 withdrawal awaiting approval (₦6,000)`);
  console.log(`  ledger balance: ₦${(balance.total / 100).toLocaleString("en-NG")}`);
  console.log(`\nRemove it all with:  node scripts/affiliate-seed-demo.mjs --remove\n`);
}

main()
  .catch((error) => {
    console.error(`\n${error.message}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end().catch(() => {});
  });

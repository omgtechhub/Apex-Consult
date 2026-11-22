/**
 * End-to-end self-test for the affiliate programme.
 *
 *   node scripts/affiliate-selftest.mjs --yes [--base http://localhost:3100]
 *
 * WHAT IT DOES
 *
 * Drives the REAL endpoints over HTTP against a running server, and inspects
 * the database directly to confirm what they wrote. It signs its own Paystack
 * webhooks with the configured secret, so the webhook signature check, the
 * settlement path and the commission engine are all genuinely exercised rather
 * than simulated.
 *
 * SAFETY
 *
 *  - Refuses to run against a LIVE Paystack key. Every payment it creates is a
 *    row in the database, and on live keys a stray settlement could touch a
 *    real transaction.
 *  - Requires `--yes`, so it cannot be run by autocompleting a filename.
 *  - Every row it creates carries the marker below, and the cleanup at the end
 *    deletes ONLY rows carrying that marker. It never issues an unscoped
 *    DELETE, and it never touches a row it did not create.
 *
 * It is written against a production build (`next build && next start`) rather
 * than the dev server, because dev-only behaviour — double-invoked effects,
 * uncached renders — would make some of these assertions meaningless.
 */
import { createHmac } from "node:crypto";
import pg from "pg";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
loadEnv({ path: ".env" });

/* -------------------------------------------------------------------------- */
/*  Configuration and guards                                                  */
/* -------------------------------------------------------------------------- */

const argv = process.argv.slice(2);
const baseIndex = argv.indexOf("--base");
const BASE = baseIndex >= 0 ? argv[baseIndex + 1] : "http://localhost:3100";

/** Every row this script creates is findable by this marker. */
const MARKER = `selftest-${Date.now()}`;
const TEST_EMAIL = `${MARKER}@altivance-selftest.invalid`;
const CLIENT_EMAIL = `client-${MARKER}@altivance-selftest.invalid`;
/** A second applicant, written so the automated screen refers it. */
const REFERRED_EMAIL = `referred-${MARKER}@altivance-selftest.invalid`;
const PASSWORD = "selftest-password-1234";

if (!argv.includes("--yes")) {
  console.error(
    "\nThis writes test rows to the database in DATABASE_URL.\n" +
      "Re-run with --yes once you are sure that is the right database.\n",
  );
  process.exit(1);
}

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const SECRET = process.env.PAYSTACK_SECRET_KEY?.trim();

if (SECRET?.startsWith("sk_live_")) {
  console.error(
    "\nREFUSING TO RUN: PAYSTACK_SECRET_KEY is a LIVE key.\n" +
      "Point the environment at test keys before running the self-test.\n",
  );
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes("sslmode=disable")
    ? false
    : { rejectUnauthorized: false },
});

/* -------------------------------------------------------------------------- */
/*  Harness                                                                   */
/* -------------------------------------------------------------------------- */

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function section(title) {
  console.log(`\n${title}\n${"-".repeat(title.length)}`);
}

const q = (sql, params) => client.query(sql, params);
const one = async (sql, params) => (await q(sql, params)).rows[0];

/**
 * `redirect: "manual"` throughout, because the whole referral mechanism IS a
 * pair of redirects and the cookies are set on the hop. Letting fetch follow
 * them would discard the `Set-Cookie` headers this test is checking.
 */
const request = (path, init = {}) =>
  fetch(`${BASE}${path}`, { redirect: "manual", ...init });

/** Collects cookies from a response into a `name=value; …` request header. */
function harvestCookies(response, jar = {}) {
  const raw = response.headers.getSetCookie?.() ?? [];
  for (const line of raw) {
    const [pair] = line.split(";");
    const index = pair.indexOf("=");
    if (index > 0) jar[pair.slice(0, index).trim()] = pair.slice(index + 1).trim();
  }
  return jar;
}

const cookieHeader = (jar) =>
  Object.entries(jar)
    .filter(([, v]) => v && v !== "")
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");

/** A correctly signed Paystack webhook, as their servers would send it. */
async function sendWebhook(event, data) {
  const body = JSON.stringify({ event, data });

  return request("/api/payments/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // HMAC-SHA512 over the RAW bytes, which is why `body` is built once and
      // sent verbatim rather than re-serialised.
      "x-paystack-signature": createHmac("sha512", SECRET ?? "").update(body, "utf8").digest("hex"),
    },
    body,
  });
}


/**
 * Initialises a checkout and returns the payment row the server wrote.
 *
 * The row is read from the database rather than taken from the response,
 * because this test runs with a DUMMY Paystack key so that no request ever
 * reaches a real payment account. Paystack therefore rejects the final step
 * and the route answers 502 — but the pending payment row, with its referral
 * attribution, has ALREADY been written by then. That ordering is deliberate
 * in `/api/payments/initialize` ("writing the row before calling Paystack is
 * what makes a lost response recoverable"), and it means the attribution logic
 * under test is the real one even without a live gateway.
 *
 * The gateway round trip itself is pre-existing, working functionality that
 * this feature did not touch.
 */
async function initPayment({ email, phone, milestone, amountNaira, cookie }) {
  const res = await request("/api/payments/initialize", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify({
      name: "Self Test Client",
      email,
      ...(phone ? { phone } : {}),
      service: "Research Assistance",
      milestone,
      amount: amountNaira,
      note: MARKER,
    }),
  });

  const row = await one(
    `SELECT * FROM payments
      WHERE note = $1 AND milestone = $2 AND amount_subunit = $3
      ORDER BY created_at DESC LIMIT 1`,
    [MARKER, milestone, Math.round(amountNaira * 100)],
  );

  return { status: res.status, row };
}

/* -------------------------------------------------------------------------- */

async function main() {
  await client.connect();

  console.log(`\nAffiliate self-test`);
  console.log(`Server:   ${BASE}`);
  console.log(`Marker:   ${MARKER}`);

  /* ---- 0. Server reachable --------------------------------------------- */

  section("0. Server");
  try {
    const res = await request("/");
    check("the site responds", res.status === 200, `got ${res.status}`);
  } catch (error) {
    console.error(
      `\nCould not reach ${BASE}. Start the server first:\n` +
        `  npx next build && npx next start -p 3100\n`,
    );
    throw error;
  }

  /* ---- 1. Registration -------------------------------------------------- */

  section("1. Registration and validation");

  const registration = {
    name: "Self Test Affiliate",
    email: TEST_EMAIL,
    phone: "08012345678",
    password: PASSWORD,
    confirmPassword: PASSWORD,
    audience: "Final-year students in my faculty who need research guidance.",
    promotionPlan: "Sharing my link in study groups and on my student blog.",
    acceptTerms: true,
  };

  const regRes = await request("/api/affiliate/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(registration),
  });
  const regBody = await regRes.json().catch(() => ({}));

  check("registration succeeds", regRes.status === 201, `got ${regRes.status}`);
  check(
    "a referral code is issued in the ALT#### format",
    /^ALT[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/.test(regBody.referralCode ?? ""),
    regBody.referralCode,
  );

  const CODE = regBody.referralCode;

  const affiliate = await one(`SELECT * FROM affiliates WHERE email = $1`, [TEST_EMAIL]);

  /**
   * A clean application is approved inside the registration request.
   *
   * This is the five-minute guarantee at its lower bound: the screen runs on
   * the request path, so there is no window in which a passing application is
   * waiting for anything. If this check fails while the next section passes,
   * automatic approval has been switched off in `affiliate_settings`.
   */
  check(
    "a clean application is approved automatically, during sign-up",
    affiliate?.status === "approved",
    affiliate?.status,
  );
  check(
    "the registration response reports the approval",
    regBody.status === "approved",
    regBody.status,
  );
  check(
    "an automatic approval is identifiable: reviewed_at set, reviewed_by null",
    !!affiliate?.reviewed_at && affiliate?.reviewed_by === null,
  );
  // localhost sends no forwarding header, so null is the expected value here.
  // What must never happen is a readable address being stored.
  check(
    "the sign-up network is recorded as a hash, or not at all",
    affiliate?.signup_ip_hash === null ||
      /^[0-9a-f]{64}$/.test(affiliate?.signup_ip_hash ?? ""),
    affiliate?.signup_ip_hash,
  );
  check("terms acceptance is timestamped", !!affiliate?.terms_accepted_at);
  check("no commission rate override is set", affiliate?.commission_rate_bps === null);
  check(
    "the password is stored as a scrypt hash, not plaintext",
    typeof affiliate?.password_hash === "string" &&
      affiliate.password_hash.includes(":") &&
      !affiliate.password_hash.includes(PASSWORD),
  );

  const dupRes = await request("/api/affiliate/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(registration),
  });
  check("a duplicate email is rejected with 409", dupRes.status === 409, `got ${dupRes.status}`);

  /* ---- 1b. The screen refers what it cannot clear ----------------------- */

  section("1b. Automated screening");

  /**
   * The same application, except that the promotion plan describes work the
   * programme forbids anyone to advertise. It must NOT be approved, and the
   * reasons must be on the row for whoever reads the queue.
   *
   * A different phone number, so this is referred for the stated reason and
   * not incidentally by the duplicate-phone check.
   */
  const referredRes = await request("/api/affiliate/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...registration,
      email: REFERRED_EMAIL,
      phone: "08087654321",
      promotionPlan:
        "I will tell my classmates you write my assignment for me and guarantee a grade.",
    }),
  });
  const referredBody = await referredRes.json().catch(() => ({}));

  check("the application is still accepted", referredRes.status === 201, `got ${referredRes.status}`);
  check(
    "an application describing forbidden promotion is NOT approved",
    referredBody.status === "pending",
    referredBody.status,
  );

  const referred = await one(`SELECT * FROM affiliates WHERE email = $1`, [REFERRED_EMAIL]);
  check("it is left pending for a person", referred?.status === "pending", referred?.status);
  check(
    "the reasons are written onto the admin note",
    typeof referred?.admin_note === "string" &&
      referred.admin_note.includes("automated-screen") &&
      /forbid/i.test(referred.admin_note),
    referred?.admin_note?.slice(0, 120),
  );
  check(
    "the response does not leak which check caught it",
    !/forbid|phrase|screen/i.test(JSON.stringify(referredBody)),
    JSON.stringify(referredBody).slice(0, 160),
  );

  const referredLog = await one(
    `SELECT action, user_id FROM activity_log
      WHERE entity_type = 'affiliate' AND entity_id = $1
      ORDER BY id DESC LIMIT 1`,
    [referred.id],
  );
  check(
    "the referral is logged with no staff member against it",
    referredLog?.action === "referred an affiliate for review" && referredLog?.user_id === null,
    `${referredLog?.action} / ${referredLog?.user_id}`,
  );

  // Re-screening must not pile up duplicate notes on the same row.
  await request("/api/affiliate/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: REFERRED_EMAIL, password: PASSWORD }),
  });
  const rescreened = await one(`SELECT admin_note FROM affiliates WHERE id = $1`, [referred.id]);
  check(
    "re-screening replaces the automated note rather than appending another",
    (rescreened?.admin_note?.match(/<!-- automated-screen -->/g) ?? []).length === 1,
    `${(rescreened?.admin_note?.match(/<!-- automated-screen -->/g) ?? []).length} blocks`,
  );

  const weakRes = await request("/api/affiliate/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...registration, email: `x-${TEST_EMAIL}`, password: "short", confirmPassword: "short" }),
  });
  check("a short password is rejected with 422", weakRes.status === 422, `got ${weakRes.status}`);

  const mismatchRes = await request("/api/affiliate/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...registration, email: `y-${TEST_EMAIL}`, confirmPassword: "different-password" }),
  });
  check("mismatched passwords are rejected", mismatchRes.status === 422, `got ${mismatchRes.status}`);

  const noTermsRes = await request("/api/affiliate/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...registration, email: `z-${TEST_EMAIL}`, acceptTerms: false }),
  });
  check("the terms checkbox is mandatory", noTermsRes.status === 422, `got ${noTermsRes.status}`);

  /* ---- 2. A pending code is inert --------------------------------------- */

  section("2. An unapproved referral code does not track");

  const pendingLanding = await request(`/api/affiliate/ref?c=${CODE}&to=%2F`);
  const pendingJar = harvestCookies(pendingLanding);

  check(
    "the visitor is still redirected to the page they asked for",
    pendingLanding.status === 302 && (pendingLanding.headers.get("location") ?? "").endsWith("/"),
    `${pendingLanding.status} -> ${pendingLanding.headers.get("location")}`,
  );
  check("no referral cookie is set for a pending affiliate", !pendingJar.altivance_ref);

  const noAttribution = await one(
    `SELECT COUNT(*)::int n FROM referral_attributions WHERE affiliate_id = $1`,
    [affiliate.id],
  );
  check("no attribution row is created", noAttribution.n === 0, `found ${noAttribution.n}`);

  /* ---- 3. Authentication ------------------------------------------------ */

  section("3. Authentication");

  const badLogin = await request("/api/affiliate/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: TEST_EMAIL, password: "wrong-password" }),
  });
  check("a wrong password is rejected with 401", badLogin.status === 401, `got ${badLogin.status}`);

  const unknownLogin = await request("/api/affiliate/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "nobody@altivance-selftest.invalid", password: PASSWORD }),
  });
  const unknownBody = await unknownLogin.json().catch(() => ({}));
  const badBody = await badLogin.json().catch(() => ({}));
  check(
    "an unknown email gives the same answer as a wrong password (no enumeration)",
    unknownLogin.status === badLogin.status && unknownBody.error === badBody.error,
  );

  let affiliateJar = {};
  const pendingLogin = await request("/api/affiliate/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: TEST_EMAIL, password: PASSWORD }),
  });
  affiliateJar = harvestCookies(pendingLogin, affiliateJar);

  check(
    "an affiliate can sign in (and is told their status)",
    pendingLogin.status === 200,
    `got ${pendingLogin.status}`,
  );
  check("a session cookie is issued", !!affiliateJar.altivance_affiliate_session);

  const sessionRow = await one(
    `SELECT token_hash FROM affiliate_sessions WHERE affiliate_id = $1`,
    [affiliate.id],
  );
  check(
    "the session token is stored only as a hash",
    !!sessionRow &&
      sessionRow.token_hash !== affiliateJar.altivance_affiliate_session &&
      sessionRow.token_hash.length === 64,
  );

  /**
   * The status screen now belongs to the REFERRED account, because the clean
   * one is already approved and sees a dashboard. Signing in separately so
   * this jar is not confused with the approved affiliate's.
   */
  let referredJar = {};
  const referredLogin = await request("/api/affiliate/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: REFERRED_EMAIL, password: PASSWORD }),
  });
  referredJar = harvestCookies(referredLogin, referredJar);

  check(
    "a referred affiliate can still sign in",
    referredLogin.status === 200,
    `got ${referredLogin.status}`,
  );

  const pendingDash = await request("/affiliate/dashboard", {
    headers: { cookie: cookieHeader(referredJar) },
  });
  const pendingHtml = await pendingDash.text();
  check(
    "a pending affiliate sees the status screen, not the dashboard",
    pendingDash.status === 200 && /Checking your application/i.test(pendingHtml),
  );
  check(
    "the pending screen does not show a balance",
    !/Available to withdraw/i.test(pendingHtml),
  );
  check(
    "the pending screen does not repeat the screen's reasons to the applicant",
    !/forbid/i.test(pendingHtml),
  );

  const approvedDash = await request("/affiliate/dashboard", {
    headers: { cookie: cookieHeader(affiliateJar) },
  });
  const approvedHtml = await approvedDash.text();
  check(
    "an automatically approved affiliate goes straight to the dashboard",
    approvedDash.status === 200 && /Your referral link/i.test(approvedHtml),
  );

  /**
   * An unauthenticated visitor must get no dashboard content.
   *
   * The assertion is about CONTENT, not the status code. `redirect()` called
   * from a streaming server layout cannot send a 3xx once the shell has begun
   * flushing, so Next answers 200 and emits a `<meta http-equiv="refresh">`
   * plus a client-side redirect instead. The existing `/admin` gate behaves
   * identically — this was checked — so it is framework behaviour rather than
   * anything specific to this feature.
   *
   * What matters is that the response carries the redirect and none of the
   * protected content, which is what is tested here.
   */
  const anonDash = await request("/affiliate/dashboard");
  const anonDashHtml = await anonDash.text();

  check(
    "an unauthenticated visitor is sent to the login page",
    /http-equiv="refresh" content="1;url=\/affiliate\/login"/.test(anonDashHtml) ||
      [302, 303, 307].includes(anonDash.status),
    `status ${anonDash.status}`,
  );
  check(
    "an unauthenticated visitor receives NO dashboard content",
    !/Available to withdraw/i.test(anonDashHtml) && !/Your referral link/i.test(anonDashHtml),
  );

  /* ---- 4. Approve, and the link comes alive ----------------------------- */

  section("4. Referral attribution");

  // This account was already approved by the automated screen at registration.
  // The statement stays as a belt-and-braces guarantee for the money path
  // below, so a failure there is never ambiguous between "attribution is
  // broken" and "the affiliate was not approved".
  await q(`UPDATE affiliates SET status = 'approved' WHERE id = $1`, [affiliate.id]);

  const landing = await request(`/api/affiliate/ref?c=${CODE}&to=%2Fpricing`);
  const visitorJar = harvestCookies(landing);

  check(
    "an approved code redirects to the requested page",
    landing.status === 302 && (landing.headers.get("location") ?? "").endsWith("/pricing"),
    `${landing.status} -> ${landing.headers.get("location")}`,
  );
  check("a signed referral cookie is set", !!visitorJar.altivance_ref);
  check(
    "the referral cookie is signed (value.expiry.signature)",
    (visitorJar.altivance_ref ?? "").split(".").length === 3,
  );
  check(
    "a readable enquiry-reference cookie is set",
    /^ENQ-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(visitorJar.altivance_enq ?? ""),
    visitorJar.altivance_enq,
  );
  check(
    "the referral response is not cacheable",
    (landing.headers.get("cache-control") ?? "").includes("no-store"),
  );

  const setCookieLines = landing.headers.getSetCookie?.() ?? [];
  check(
    "the attribution cookie is HttpOnly",
    setCookieLines.some((l) => l.startsWith("altivance_ref=") && /HttpOnly/i.test(l)),
  );
  check(
    "the attribution cookie is SameSite=Lax (so it survives arriving from WhatsApp)",
    setCookieLines.some((l) => l.startsWith("altivance_ref=") && /SameSite=Lax/i.test(l)),
  );
  check(
    "the enquiry cookie is NOT HttpOnly (the WhatsApp button must read it)",
    setCookieLines.some((l) => l.startsWith("altivance_enq=") && !/HttpOnly/i.test(l)),
  );

  const attribution = await one(
    `SELECT * FROM referral_attributions WHERE affiliate_id = $1`,
    [affiliate.id],
  );
  check("an attribution row is created", !!attribution);
  check("the landing path is recorded", attribution?.landing_path === "/pricing", attribution?.landing_path);
  check("the click count starts at 1", attribution?.click_count === 1);
  check(
    "the attribution window is ~30 days",
    (() => {
      const days = (new Date(attribution.expires_at) - Date.now()) / 864e5;
      return days > 29 && days < 31;
    })(),
  );

  const click = await one(
    `SELECT * FROM referral_clicks WHERE affiliate_id = $1 ORDER BY id DESC LIMIT 1`,
    [affiliate.id],
  );
  check("a click row is recorded", !!click);
  check("the click is marked unique", click?.is_unique === true);
  check(
    "the IP is stored as a salted hash, never in the clear",
    click?.ip_hash === null || /^[0-9a-f]{64}$/.test(click.ip_hash),
  );

  /* ---- 5. Returning visitor --------------------------------------------- */

  section("5. Returning visitors and bad input");

  const returning = await request(`/api/affiliate/ref?c=${CODE}&to=%2F`, {
    headers: { cookie: `altivance_ref=${visitorJar.altivance_ref}` },
  });
  const returningJar = harvestCookies(returning);

  const afterReturn = await one(`SELECT * FROM referral_attributions WHERE id = $1`, [
    attribution.id,
  ]);
  check("a return visit increments the click count", afterReturn.click_count === 2, String(afterReturn.click_count));

  const attributionCount = await one(
    `SELECT COUNT(*)::int n FROM referral_attributions WHERE affiliate_id = $1`,
    [affiliate.id],
  );
  check("a return visit does NOT create a second attribution", attributionCount.n === 1, `found ${attributionCount.n}`);
  check(
    "the enquiry reference is preserved across visits",
    returningJar.altivance_enq === visitorJar.altivance_enq,
  );
  check(
    "the window is extended on a return visit",
    new Date(afterReturn.expires_at) >= new Date(attribution.expires_at),
  );

  const unknownCode = await request(`/api/affiliate/ref?c=ALTZZZZ&to=%2F`);
  check("an unknown code still serves the page", unknownCode.status === 302);
  check("an unknown code sets no cookie", !harvestCookies(unknownCode).altivance_ref);

  const junkCode = await request(`/api/affiliate/ref?c=${encodeURIComponent("<script>")}&to=%2F`);
  check("a malformed code is handled without error", junkCode.status === 302, `got ${junkCode.status}`);

  for (const [label, target] of [
    ["a protocol-relative URL", "//evil.example.com"],
    ["an absolute URL", "https://evil.example.com"],
    ["a backslash escape", "/\\evil.example.com"],
  ]) {
    const res = await request(`/api/affiliate/ref?c=${CODE}&to=${encodeURIComponent(target)}`);
    const location = res.headers.get("location") ?? "";
    let host = "";
    try {
      host = new URL(location, BASE).host;
    } catch {
      host = "unparseable";
    }
    check(`open redirect is blocked: ${label}`, host === new URL(BASE).host, `${location}`);
  }

  const shortLink = await request(`/r/${CODE}`);
  check(
    "the short link /r/CODE also attributes",
    shortLink.status === 302 && !!harvestCookies(shortLink).altivance_ref,
    `got ${shortLink.status}`,
  );

  /* ---- 6. WhatsApp enquiry beacon --------------------------------------- */

  section("6. WhatsApp and contact attribution");

  const beacon = await request("/api/affiliate/enquiry", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: `altivance_ref=${visitorJar.altivance_ref}` },
    body: JSON.stringify({ channel: "whatsapp" }),
  });
  check("the WhatsApp beacon is accepted", beacon.status === 204, `got ${beacon.status}`);

  const afterBeacon = await one(`SELECT * FROM referral_attributions WHERE id = $1`, [attribution.id]);
  check("the WhatsApp click is counted", afterBeacon.whatsapp_clicks === 1, String(afterBeacon.whatsapp_clicks));
  check("the channel is recorded", afterBeacon.last_enquiry_channel === "whatsapp");

  const anonBeacon = await request("/api/affiliate/enquiry", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channel: "whatsapp" }),
  });
  check("a beacon with no referral cookie is a harmless no-op", anonBeacon.status === 204);

  const forgedBeacon = await request("/api/affiliate/enquiry", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: "altivance_ref=forged.9999999999999.deadbeef" },
    body: JSON.stringify({ channel: "whatsapp" }),
  });
  const afterForged = await one(`SELECT whatsapp_clicks FROM referral_attributions WHERE id = $1`, [
    attribution.id,
  ]);
  check(
    "a forged referral cookie cannot claim an enquiry",
    forgedBeacon.status === 204 && afterForged.whatsapp_clicks === 1,
  );

  const refLookup = await request("/api/affiliate/enquiry", {
    headers: { cookie: `altivance_ref=${visitorJar.altivance_ref}` },
  });
  const refLookupBody = await refLookup.json().catch(() => ({}));
  check(
    "the enquiry reference can be read back for the prefilled message",
    refLookupBody.ref === visitorJar.altivance_enq,
    `${refLookupBody.ref} vs ${visitorJar.altivance_enq}`,
  );

  const contact = await request("/api/contacts", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: `altivance_ref=${visitorJar.altivance_ref}` },
    body: JSON.stringify({
      name: "Self Test Client",
      email: CLIENT_EMAIL,
      phone: "08098765432",
      service: "Research Assistance",
      message: `Self-test enquiry ${MARKER}`,
    }),
  });
  const contactBody = await contact.json().catch(() => ({}));
  check("a contact form submission succeeds", contact.status === 200, `got ${contact.status}`);
  check("the contact response carries the enquiry reference", contactBody.enquiryRef === visitorJar.altivance_enq);

  const afterContact = await one(`SELECT * FROM referral_attributions WHERE id = $1`, [attribution.id]);
  check(
    "the client's email is captured on the attribution (enables the email fallback)",
    afterContact.client_email === CLIENT_EMAIL,
    afterContact.client_email,
  );

  /* ---- 7. Payment attribution ------------------------------------------- */

  section("7. Payment attribution and commission");

  /**
   * The checkout is initialised through the real endpoint with the referral
   * cookie attached, so the attribution stamped on the payment row is produced
   * by the production code path, not by this script.
   */
  const deposit = await initPayment({
    email: CLIENT_EMAIL,
    phone: "08098765432",
    milestone: "deposit",
    amountNaira: 150000,
    cookie: `altivance_ref=${visitorJar.altivance_ref}`,
  });

  check(
    "the checkout writes a pending payment row",
    !!deposit.row,
    `initialize returned ${deposit.status}`,
  );

  if (!deposit.row) {
    console.log("\n  Skipping the commission tests — no payment row was written.");
  } else {
    const payment = deposit.row;
    const REF = payment.reference;

    check("the payment row is attributed to the affiliate", payment.affiliate_id === affiliate.id);
    check("the attribution row is linked to the payment", payment.referral_attribution_id === attribution.id);
    check("the attribution source is recorded as the cookie", payment.attribution_source === "cookie");
    check("the payment starts pending", payment.status === "pending");
    check("the amount is stored as integer kobo", payment.amount_subunit === 15_000_000, String(payment.amount_subunit));

    /**
     * Mark the payment settled, exactly as a verified Paystack response would.
     *
     * `settlePayment()` short-circuits on an already-successful row and calls
     * the commission hook without re-contacting Paystack, so firing a signed
     * webhook from here drives the REAL settlement and commission code — the
     * signature check, the idempotency guard and the ledger logic are all the
     * production ones. Only the gateway's own verdict is stood in for, which
     * is the one thing a test cannot obtain for a transaction nobody paid.
     */
    await q(
      `UPDATE payments SET status = 'success', paid_at = now(), channel = 'card' WHERE reference = $1`,
      [REF],
    );

    const hook = await sendWebhook("charge.success", { reference: REF, amount: 15_000_000 });
    check("a correctly signed webhook is accepted", hook.status === 200, `got ${hook.status}`);

    const commission = await one(`SELECT * FROM affiliate_commissions WHERE payment_id = $1`, [payment.id]);
    check("a commission is created from the verified payment", !!commission);
    check("the rate is the 10% programme default", commission?.rate_bps === 1000, String(commission?.rate_bps));
    check(
      "the commission is 10% of the payment, in kobo",
      commission?.amount_subunit === 1_500_000,
      `${commission?.amount_subunit} (expected 1500000)`,
    );
    check("the commission starts pending, not approved", commission?.status === "pending");
    check("the rate is snapshotted onto the row", commission?.rate_bps === 1000);
    check(
      "the commission is NOT yet in the ledger (pending earns nothing)",
      (await one(`SELECT COUNT(*)::int n FROM affiliate_ledger WHERE affiliate_id = $1`, [affiliate.id])).n === 0,
    );

    const converted = await one(`SELECT * FROM referral_attributions WHERE id = $1`, [attribution.id]);
    check("the referral is marked converted", converted.status === "converted" && !!converted.converted_at);

    /* ---- Duplicate prevention ---- */

    await sendWebhook("charge.success", { reference: REF, amount: 15_000_000 });
    await sendWebhook("charge.success", { reference: REF, amount: 15_000_000 });

    const commissionCount = await one(
      `SELECT COUNT(*)::int n FROM affiliate_commissions WHERE payment_id = $1`,
      [payment.id],
    );
    check(
      "repeated webhook deliveries create exactly ONE commission",
      commissionCount.n === 1,
      `found ${commissionCount.n}`,
    );

    const badSig = await request("/api/payments/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-paystack-signature": "0".repeat(128) },
      body: JSON.stringify({ event: "charge.success", data: { reference: REF } }),
    });
    check("a webhook with a bad signature is rejected with 401", badSig.status === 401, `got ${badSig.status}`);

    const noSig = await request("/api/payments/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "charge.success", data: { reference: REF } }),
    });
    check("a webhook with no signature is rejected", noSig.status === 401, `got ${noSig.status}`);

    /* ---- Instalments ---- */

    section("8. Instalments");

    const instalments = [
      ["draft", 4_500_000, 450_000],
      ["final", 3_000_000, 300_000],
    ];

    for (const [milestone, amount, expected] of instalments) {
      const { row: instalmentPayment, status } = await initPayment({
        email: CLIENT_EMAIL,
        milestone,
        amountNaira: amount / 100,
        cookie: `altivance_ref=${visitorJar.altivance_ref}`,
      });

      if (!instalmentPayment) {
        check(`the ${milestone} instalment writes a payment row`, false, `status ${status}`);
        continue;
      }

      check(
        `the ${milestone} instalment is attributed to the same referral`,
        instalmentPayment.referral_attribution_id === attribution.id,
      );

      await q(`UPDATE payments SET status = 'success', paid_at = now() WHERE id = $1`, [
        instalmentPayment.id,
      ]);
      await sendWebhook("charge.success", {
        reference: instalmentPayment.reference,
        amount,
      });

      const row = await one(`SELECT * FROM affiliate_commissions WHERE payment_id = $1`, [
        instalmentPayment.id,
      ]);

      check(
        `the ${milestone} instalment earns its own commission of ${expected} kobo`,
        row?.amount_subunit === expected,
        `${row?.amount_subunit}`,
      );
      check(`the ${milestone} commission records its milestone`, row?.milestone === milestone, row?.milestone);
    }

    const allCommissions = await one(
      `SELECT COUNT(*)::int n, COALESCE(SUM(amount_subunit),0)::int total
         FROM affiliate_commissions WHERE affiliate_id = $1`,
      [affiliate.id],
    );
    check(
      "three instalments produce three commissions totalling 10% of the project",
      allCommissions.n === 3 && allCommissions.total === 2_250_000,
      `${allCommissions.n} rows, ${allCommissions.total} kobo`,
    );

    /* ---- Refund ---- */

    section("9. Refunds");

    // Approve the first commission so the reversal has something to claw back.
    await q(
      `UPDATE affiliate_commissions SET status='approved', approved_at=now() WHERE payment_id=$1`,
      [payment.id],
    );
    await q(
      `INSERT INTO affiliate_ledger (affiliate_id, entry_type, amount_subunit, source_type, source_id, note)
       VALUES ($1,'commission',$2,'commission',$3,'self-test approval')`,
      [affiliate.id, 1_500_000, commission.id],
    );

    const beforeRefund = await one(
      `SELECT COALESCE(SUM(amount_subunit),0)::int total FROM affiliate_ledger WHERE affiliate_id=$1`,
      [affiliate.id],
    );
    check("the approved commission is in the ledger", beforeRefund.total === 1_500_000, String(beforeRefund.total));

    const refundHook = await sendWebhook("refund.processed", {
      transaction: { reference: REF },
      amount: 15_000_000,
      merchant_note: "Self-test refund",
    });
    check("a signed refund webhook is accepted", refundHook.status === 200, `got ${refundHook.status}`);

    const refunded = await one(`SELECT * FROM payments WHERE reference = $1`, [REF]);
    check("the payment records the refund", !!refunded.refunded_at);
    check("the refunded amount is recorded", refunded.refunded_amount_subunit === 15_000_000);

    const reversedCommission = await one(`SELECT * FROM affiliate_commissions WHERE payment_id=$1`, [payment.id]);
    check("the commission is reversed", reversedCommission.status === "reversed", reversedCommission.status);
    check("the reversal records a reason", !!reversedCommission.reversal_reason);

    const afterRefund = await one(
      `SELECT COALESCE(SUM(amount_subunit),0)::int total FROM affiliate_ledger WHERE affiliate_id=$1`,
      [affiliate.id],
    );
    check(
      "the ledger is debited so the balance returns to zero",
      afterRefund.total === 0,
      `${afterRefund.total} kobo`,
    );
  }

  /* ---- 10. Self-referral ------------------------------------------------ */

  section("10. Self-referral prevention");

  const selfReferral = await initPayment({
    // The affiliate's OWN email address, through their OWN link.
    email: TEST_EMAIL,
    milestone: "full",
    amountNaira: 50000,
    cookie: `altivance_ref=${visitorJar.altivance_ref}`,
  });

  if (selfReferral.row) {
    check(
      "a payment made by the affiliate through their own link is NOT attributed",
      selfReferral.row.affiliate_id === null,
      `affiliate_id = ${selfReferral.row.affiliate_id}`,
    );

    await q(`UPDATE payments SET status='success', paid_at=now() WHERE id=$1`, [selfReferral.row.id]);
    await sendWebhook("charge.success", {
      reference: selfReferral.row.reference,
      amount: 5_000_000,
    });

    const selfCommission = await one(
      `SELECT COUNT(*)::int n FROM affiliate_commissions WHERE payment_id=$1`,
      [selfReferral.row.id],
    );
    check("no commission is created for a self-referral", selfCommission.n === 0, `found ${selfCommission.n}`);
  } else {
    check("the self-referral payment row is written", false, `status ${selfReferral.status}`);
  }

  /* ---- 11. Phone-based self-referral ------------------------------------ */

  const phoneSelf = await initPayment({
    email: `other-${MARKER}@altivance-selftest.invalid`,
    // The same number as the affiliate, written in international form.
    phone: "+2348012345678",
    milestone: "part",
    amountNaira: 50000,
    cookie: `altivance_ref=${visitorJar.altivance_ref}`,
  });

  if (phoneSelf.row) {
    check(
      "self-referral is caught across phone-number formats (+234… vs 080…)",
      phoneSelf.row.affiliate_id === null,
      `affiliate_id = ${phoneSelf.row.affiliate_id}`,
    );
  }

  /* ---- 12. Withdrawals -------------------------------------------------- */

  section("11. Withdrawals");

  // Re-authenticate: the affiliate is now approved, so the session reaches the
  // real dashboard rather than the status screen.
  const login = await request("/api/affiliate/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: TEST_EMAIL, password: PASSWORD }),
  });
  affiliateJar = harvestCookies(login, affiliateJar);

  const dash = await request("/affiliate/dashboard", { headers: { cookie: cookieHeader(affiliateJar) } });
  const dashHtml = await dash.text();
  check("an approved affiliate reaches the dashboard", dash.status === 200 && /Available to withdraw/i.test(dashHtml));
  check("the dashboard shows the referral code", dashHtml.includes(CODE));
  check(
    "the dashboard does NOT leak the referred client's email",
    !dashHtml.includes(CLIENT_EMAIL),
  );

  const noBank = await request("/api/affiliate/withdrawals", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: cookieHeader(affiliateJar) },
    body: JSON.stringify({ amount: "10000" }),
  });
  check(
    "a withdrawal without bank details is refused with 409",
    noBank.status === 409,
    `got ${noBank.status}`,
  );

  const badBank = await request("/api/affiliate/bank", {
    method: "PUT",
    headers: { "Content-Type": "application/json", cookie: cookieHeader(affiliateJar) },
    body: JSON.stringify({ bankName: "Test Bank", bankAccountName: "Self Test", bankAccountNumber: "12345" }),
  });
  check("a 5-digit account number is rejected", badBank.status === 422, `got ${badBank.status}`);

  const saveBank = await request("/api/affiliate/bank", {
    method: "PUT",
    headers: { "Content-Type": "application/json", cookie: cookieHeader(affiliateJar) },
    body: JSON.stringify({
      bankName: "Self Test Bank",
      bankAccountName: "Self Test Affiliate",
      bankAccountNumber: "0123456789",
    }),
  });
  check("valid bank details are accepted", saveBank.status === 200, `got ${saveBank.status}`);

  const anonBank = await request("/api/affiliate/bank", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bankName: "Attacker Bank",
      bankAccountName: "Attacker",
      bankAccountNumber: "9999999999",
    }),
  });
  check("bank details cannot be changed without a session", anonBank.status === 401, `got ${anonBank.status}`);

  // Credit the ledger to simulate approved commissions, so the withdrawal
  // arithmetic can be tested independently of the approval UI.
  await q(
    `INSERT INTO affiliate_ledger (affiliate_id, entry_type, amount_subunit, source_type, source_id, note)
     VALUES ($1,'commission',$2,'manual',$3,'self-test credit')`,
    [affiliate.id, 1_200_000, MARKER],
  );

  const belowMin = await request("/api/affiliate/withdrawals", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: cookieHeader(affiliateJar) },
    body: JSON.stringify({ amount: "1000" }),
  });
  check("a withdrawal below the ₦5,000 minimum is refused", belowMin.status === 422, `got ${belowMin.status}`);

  const overBalance = await request("/api/affiliate/withdrawals", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: cookieHeader(affiliateJar) },
    body: JSON.stringify({ amount: "50000" }),
  });
  check(
    "a withdrawal above the available balance is refused",
    overBalance.status === 422,
    `got ${overBalance.status}`,
  );

  /**
   * The race. Two identical requests fired together against a ₦12,000 balance.
   * Exactly one must succeed — that is what `SELECT … FOR UPDATE` in
   * `requestWithdrawal` is for.
   */
  const [raceA, raceB] = await Promise.all([
    request("/api/affiliate/withdrawals", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: cookieHeader(affiliateJar) },
      body: JSON.stringify({ amount: "12000" }),
    }),
    request("/api/affiliate/withdrawals", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: cookieHeader(affiliateJar) },
      body: JSON.stringify({ amount: "12000" }),
    }),
  ]);

  const successes = [raceA, raceB].filter((r) => r.status === 201).length;
  check(
    "two simultaneous withdrawal requests produce exactly one withdrawal",
    successes === 1,
    `${successes} succeeded (${raceA.status}, ${raceB.status})`,
  );

  const withdrawals = await one(
    `SELECT COUNT(*)::int n, COALESCE(SUM(amount_subunit),0)::int total
       FROM affiliate_withdrawals WHERE affiliate_id=$1`,
    [affiliate.id],
  );
  check("only one withdrawal row exists", withdrawals.n === 1, `found ${withdrawals.n}`);

  const balance = await one(
    `SELECT COALESCE(SUM(amount_subunit),0)::int total FROM affiliate_ledger WHERE affiliate_id=$1`,
    [affiliate.id],
  );
  check(
    "the balance is debited the moment the request is made",
    balance.total === 0,
    `${balance.total} kobo (expected 0)`,
  );

  const second = await request("/api/affiliate/withdrawals", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: cookieHeader(affiliateJar) },
    body: JSON.stringify({ amount: "6000" }),
  });
  check("a second open request is refused with 409", second.status === 409, `got ${second.status}`);

  const openWithdrawal = await one(
    `SELECT * FROM affiliate_withdrawals WHERE affiliate_id=$1 LIMIT 1`,
    [affiliate.id],
  );
  check(
    "the bank details are snapshotted onto the withdrawal",
    openWithdrawal.bank_account_number === "0123456789" && openWithdrawal.bank_name === "Self Test Bank",
  );

  const lockedBank = await request("/api/affiliate/bank", {
    method: "PUT",
    headers: { "Content-Type": "application/json", cookie: cookieHeader(affiliateJar) },
    body: JSON.stringify({
      bankName: "Changed Bank",
      bankAccountName: "Changed Name",
      bankAccountNumber: "9876543210",
    }),
  });
  check(
    "bank details are locked while a withdrawal is open",
    lockedBank.status === 409,
    `got ${lockedBank.status}`,
  );

  const cancel = await request("/api/affiliate/withdrawals", {
    method: "DELETE",
    headers: { "Content-Type": "application/json", cookie: cookieHeader(affiliateJar) },
    body: JSON.stringify({ id: openWithdrawal.id }),
  });
  check("the affiliate can cancel their own pending request", cancel.status === 200, `got ${cancel.status}`);

  const afterCancel = await one(
    `SELECT COALESCE(SUM(amount_subunit),0)::int total FROM affiliate_ledger WHERE affiliate_id=$1`,
    [affiliate.id],
  );
  check(
    "cancelling returns the money to the balance",
    afterCancel.total === 1_200_000,
    `${afterCancel.total} kobo`,
  );

  const entries = (
    await q(`SELECT entry_type FROM affiliate_ledger WHERE affiliate_id=$1 ORDER BY id`, [affiliate.id])
  ).rows.map((r) => r.entry_type);
  check(
    "the ledger is append-only — the hold and its release both remain",
    entries.includes("withdrawal-hold") && entries.includes("withdrawal-release"),
    entries.join(", "),
  );

  /* ---- 13. Suspension --------------------------------------------------- */

  section("12. Suspension");

  await q(`UPDATE affiliates SET status='suspended' WHERE id=$1`, [affiliate.id]);

  const suspendedWithdraw = await request("/api/affiliate/withdrawals", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: cookieHeader(affiliateJar) },
    body: JSON.stringify({ amount: "6000" }),
  });
  check(
    "a suspended affiliate cannot request a withdrawal",
    suspendedWithdraw.status === 403 || suspendedWithdraw.status === 401,
    `got ${suspendedWithdraw.status}`,
  );

  const suspendedLanding = await request(`/api/affiliate/ref?c=${CODE}&to=%2F`);
  check(
    "a suspended affiliate's link stops attributing immediately",
    !harvestCookies(suspendedLanding).altivance_ref,
  );

  const suspendedDash = await request("/affiliate/dashboard", {
    headers: { cookie: cookieHeader(affiliateJar) },
  });
  const suspendedHtml = await suspendedDash.text();
  check(
    "a suspended affiliate sees the status screen, not earnings",
    /Suspended/i.test(suspendedHtml) && !/Available to withdraw/i.test(suspendedHtml),
  );

  await q(`UPDATE affiliates SET status='approved' WHERE id=$1`, [affiliate.id]);

  /* ---- 14. Admin authorisation ------------------------------------------ */

  section("13. Admin authorisation");

  const anonExport = await request("/api/admin/affiliates/export?days=30");
  check(
    "the CSV export refuses an unauthenticated request",
    anonExport.status === 403,
    `got ${anonExport.status}`,
  );

  // Content-based, for the streaming-redirect reason documented in section 3.
  const anonAdmin = await request("/admin/affiliates");
  const anonAdminHtml = await anonAdmin.text();
  check(
    "the admin affiliates page sends an unauthenticated visitor to the login page",
    /url=\/admin\/login/.test(anonAdminHtml) || [302, 303, 307].includes(anonAdmin.status),
    `status ${anonAdmin.status}`,
  );
  check(
    "the admin page leaks no affiliate data to an anonymous visitor",
    !/Programme settings/i.test(anonAdminHtml) && !/Awaiting review/i.test(anonAdminHtml),
  );

  const affiliateOnAdmin = await request("/admin/affiliates", {
    headers: { cookie: cookieHeader(affiliateJar) },
  });
  const affiliateOnAdminHtml = await affiliateOnAdmin.text();
  check(
    "an affiliate session does not grant admin access",
    (/url=\/admin\/login/.test(affiliateOnAdminHtml) ||
      [302, 303, 307].includes(affiliateOnAdmin.status)) &&
      !/Programme settings/i.test(affiliateOnAdminHtml),
    `status ${affiliateOnAdmin.status}`,
  );

  const anonBookings = await request("/api/bookings");
  check(
    "GET /api/bookings no longer leaks the client list",
    anonBookings.status === 404,
    `got ${anonBookings.status}`,
  );

  /* ---- 15. Public pages ------------------------------------------------- */

  section("14. Public pages");

  for (const [path, needle] of [
    ["/affiliate-program", "10%"],
    ["/affiliate-program/terms", "Academic integrity"],
    ["/affiliate/register", "Apply to the affiliate programme"],
    ["/affiliate/login", "Affiliate sign in"],
  ]) {
    const res = await request(path);
    const html = await res.text();
    check(`${path} renders`, res.status === 200, `got ${res.status}`);
    check(`${path} contains its key content`, html.includes(needle));
  }

  const programme = await (await request("/affiliate-program")).text();
  check(
    "the landing page states the ₦5,000 minimum from live settings",
    programme.includes("5,000"),
  );
  check(
    "the dashboard is excluded from search engines",
    (await (await request("/affiliate/login")).text()).length > 0 &&
      /noindex/i.test(
        (await request("/affiliate/dashboard", { headers: { cookie: cookieHeader(affiliateJar) } })).headers.get(
          "x-robots-tag",
        ) ??
          (await (
            await request("/affiliate/dashboard", { headers: { cookie: cookieHeader(affiliateJar) } })
          ).text()),
      ),
  );

  /* ---- 16. The existing site still works -------------------------------- */

  section("15. Existing functionality");

  for (const path of ["/", "/services", "/pricing", "/pay", "/contact", "/book", "/faq", "/blog", "/about"]) {
    const res = await request(path);
    check(`${path} still returns 200`, res.status === 200, `got ${res.status}`);
  }

  const health = await request("/api/health");
  const healthBody = await health.json().catch(() => ({}));
  check("the health endpoint reports OK", health.status === 200 && healthBody.ok !== false, JSON.stringify(healthBody));

  const plainVisit = await request("/pricing");
  check(
    "an ordinary visitor receives no affiliate cookies",
    !harvestCookies(plainVisit).altivance_ref && !harvestCookies(plainVisit).altivance_enq,
  );
}

/* -------------------------------------------------------------------------- */
/*  Cleanup                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Removes ONLY what this run created, identified by the marker.
 *
 * The affiliate delete cascades to its sessions, clicks, attributions,
 * commissions, withdrawals and ledger entries — those foreign keys are
 * `ON DELETE CASCADE` precisely so an affiliate can be removed cleanly.
 * Payments are deleted by their own marker, never by a join, and contacts by
 * the marker in their message. Nothing here can match a row created outside
 * this run.
 */
async function cleanup() {
  try {
    const payments = await q(`DELETE FROM payments WHERE note = $1 RETURNING id`, [MARKER]);
    const contacts = await q(`DELETE FROM contacts WHERE message LIKE $1 RETURNING id`, [`%${MARKER}%`]);
    const affiliates = await q(`DELETE FROM affiliates WHERE email LIKE $1 RETURNING id`, [`%${MARKER}%`]);

    console.log(
      `\nCleanup: removed ${affiliates.rowCount} affiliate(s), ${payments.rowCount} payment(s), ${contacts.rowCount} contact(s).`,
    );
  } catch (error) {
    console.error(`\nCleanup failed — test rows may remain. Marker: ${MARKER}`);
    console.error(error.message);
  }
}

main()
  .catch((error) => {
    failed += 1;
    failures.push(`harness error: ${error.message}`);
    console.error(`\nHarness error: ${error.stack}`);
  })
  .finally(async () => {
    await cleanup();
    await client.end().catch(() => {});

    console.log(`\n${"=".repeat(60)}`);
    console.log(`  ${passed} passed, ${failed} failed`);
    console.log(`${"=".repeat(60)}`);

    if (failures.length > 0) {
      console.log("\nFailures:");
      for (const f of failures) console.log(`  - ${f}`);
      console.log("");
    }

    process.exitCode = failed > 0 ? 1 : 0;
  });

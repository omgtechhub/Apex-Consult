/**
 * Exercises the automated screen's rules, on their own.
 *
 *   node scripts/affiliate-screen-test.mjs
 *
 * No server, no database, no build step — `src/lib/affiliate/screen.ts` imports
 * nothing, so Node runs it directly. That is the whole reason those rules live
 * in their own module: the decision they feed needs a database and a request,
 * and the rules themselves should be checkable in a second.
 *
 * The database-backed half of the screen (duplicate phone, applications per
 * connection) and the approval itself are covered by
 * `npm run affiliates:test`, which drives the real endpoints.
 */
import { screenApplicationText, normalisePhone } from "../src/lib/affiliate/screen.ts";

let passed = 0;
const failures = [];

function check(label, condition, detail) {
  if (condition) {
    passed += 1;
    console.log(`  ok    ${label}`);
  } else {
    failures.push(label);
    console.log(`  FAIL  ${label}${detail === undefined ? "" : `  (${detail})`}`);
  }
}

/** A complete application that should sail through every check. */
const clean = {
  name: "Chidinma Okafor",
  email: "chidinma.okafor@gmail.com",
  phone: "08031234567",
  audience:
    "Final-year students in my department who are starting their projects and need methodology help.",
  promotionPlan:
    "I will share my link in my faculty WhatsApp groups and write a short post about research support on my blog.",
  website: "instagram.com/chidinma.writes",
};

const screen = (overrides) => screenApplicationText({ ...clean, ...overrides });

console.log("\nAutomated screen rules\n");

console.log("1. The clean case");
{
  const r = screen({});
  check("a complete, honest application is approved", r.decision === "approve", r.reasons.join(" | "));
  check("and carries no reasons", r.reasons.length === 0);
}

console.log("\n2. Promotion the terms forbid");
for (const [label, plan] of [
  ["essay writing", "I will tell students you write my essay for them overnight."],
  ["exam sitting", "My angle is take my exam services for busy workers."],
  ["guaranteed grades", "I will advertise a guaranteed grade on every project."],
  ["plagiarism evasion", "People want to bypass turnitin and I will say you can."],
  ["ghostwriting", "Marketing it as a ghostwriting service to my classmates."],
  ["bought traffic", "I plan to buy traffic from a click farm to get volume fast."],
  ["coupon listings", "I will put Altivance on a coupon site and a cashback site."],
  ["brand bidding", "Running google ads on your brand name to catch searches."],
  ["self-referral", "Honestly I just want to refer myself and save money."],
]) {
  const r = screen({ promotionPlan: plan });
  check(`${label} is referred, not approved`, r.decision === "refer", r.reasons.join(" | "));
}

console.log("\n3. Matching is on words, not substrings");
{
  // "expo" is campus slang for malpractice material and IS on the list; a word
  // that merely contains it must not trip. This is the check that would have
  // caught a naive `includes()`.
  const r = screen({
    audience: "I run an exposition stand at campus events and meet many students there.",
    promotionPlan: "I will hand out my link at the exposition and in my course group chats.",
  });
  check('"exposition" does not match "expo"', r.decision === "approve", r.reasons.join(" | "));

  const r2 = screen({ promotionPlan: "I sell expo to students before every exam." });
  check('"expo" on its own does match', r2.decision === "refer");
}

console.log("\n4. Contactability");
{
  const r = screen({ email: "someone@mailinator.com" });
  check("a disposable inbox is referred", r.decision === "refer");
  check("and the reason names the domain", /mailinator\.com/.test(r.reasons.join(" ")), r.reasons.join(" | "));
}

console.log("\n5. An application that was actually written");
{
  check("a one-word audience is referred", screen({ audience: "students" }).decision === "refer");
  check("a one-word plan is referred", screen({ promotionPlan: "whatsapp" }).decision === "refer");

  // Six single letters is six "words" to a naive split, and nothing to a human.
  check(
    "padding with single characters does not pass the length check",
    screen({ audience: "a b c d e f g h" }).decision === "refer",
  );

  const same = "I will promote this to the students in my department who need help.";
  check(
    "the same text pasted into both boxes is referred",
    screen({ audience: same, promotionPlan: same }).decision === "refer",
  );
}

console.log("\n6. A name a bank account could match");
{
  check("a single-token name is referred", screen({ name: "Dave" }).decision === "refer");
  check("an initial-only name is referred", screen({ name: "D O" }).decision === "refer");
  check("a real full name passes", screen({ name: "David Omigie" }).decision === "approve");
  check("three names pass", screen({ name: "Ngozi Amaka Eze" }).decision === "approve");
}

console.log("\n7. Reasons accumulate, and are reportable");
{
  const r = screen({ name: "X", email: "x@yopmail.com", audience: "no", promotionPlan: "no" });
  check("every failing check contributes a reason", r.reasons.length >= 4, `${r.reasons.length} reasons`);
  check(
    "each reason is a sentence an admin can read",
    r.reasons.every((x) => typeof x === "string" && x.length > 15 && x.endsWith(".")),
    JSON.stringify(r.reasons),
  );
}

console.log("\n8. Phone normalisation (feeds the duplicate-account check)");
{
  check("local format", normalisePhone("08031234567") === "8031234567");
  check("international format matches it", normalisePhone("+2348031234567") === "8031234567");
  check("spaces and dashes are ignored", normalisePhone("0803-123 4567") === "8031234567");
  check("a too-short number is not a number", normalisePhone("12345") === null);
  check("empty input is null", normalisePhone("") === null && normalisePhone(null) === null);
}

console.log(
  `\n${failures.length === 0 ? "PASS" : "FAIL"} — ${passed} checks passed, ${failures.length} failed\n`,
);

if (failures.length > 0) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
}

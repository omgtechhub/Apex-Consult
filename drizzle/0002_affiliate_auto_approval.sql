-- ============================================================================
--  0002 — Automated affiliate approval
-- ============================================================================
--  Adds what the automated screen needs that the schema could not already
--  answer, and seeds the two settings that control it.
--
--  Idempotent throughout (`IF NOT EXISTS`), like 0001, so re-running this to
--  bring a second environment up to date is safe.
-- ----------------------------------------------------------------------------

-- The network an application arrived from, salted and hashed — never the IP.
--
-- This is the one fraud signal the screen cannot derive from the application
-- text: ten applications in an hour from one connection is the shape of a
-- commission farm, and a single application is indistinguishable from a real
-- one without it. Hashed with the same server key as `referral_clicks.ip_hash`
-- so the two can be compared without either holding a readable address.
ALTER TABLE "affiliates"
  ADD COLUMN IF NOT EXISTS "signup_ip_hash" varchar(64);

-- Backs the velocity check, which runs on every registration. Partial: rows
-- with no hash (every account created before this migration) are never looked
-- up this way and would only bloat the index.
CREATE INDEX IF NOT EXISTS "affiliates_signup_ip_idx"
  ON "affiliates" ("signup_ip_hash", "created_at")
  WHERE "signup_ip_hash" IS NOT NULL;

-- Backs the pending sweep in /api/affiliate/auto-approve, which asks for
-- pending rows in registration order.
CREATE INDEX IF NOT EXISTS "affiliates_status_created_idx"
  ON "affiliates" ("status", "created_at");

-- The two knobs, seeded so the admin screen shows real rows rather than
-- implicit defaults. ON CONFLICT DO NOTHING: a re-run must never overwrite a
-- value an admin has since changed.
--
--   auto_approve_affiliates   master switch. On, because the programme is
--                             meant to approve clean applications itself.
--   auto_approve_hold_seconds cooling-off window before a clean application
--                             is approved. 0 = approve in the registration
--                             request. Capped at 300 in code, so the promise
--                             of "within five minutes" is enforced by the
--                             application and not by convention.
INSERT INTO "affiliate_settings" ("key", "value") VALUES
  ('auto_approve_affiliates', 'true'),
  ('auto_approve_hold_seconds', '0')
ON CONFLICT ("key") DO NOTHING;

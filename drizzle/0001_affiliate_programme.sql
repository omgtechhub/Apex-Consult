-- ===========================================================================
-- Affiliate programme
-- ---------------------------------------------------------------------------
-- ADDITIVE ONLY. Every statement in this file either creates something new or
-- adds a nullable column. There is no DROP, no ALTER of an existing column's
-- type, no DELETE and no UPDATE of existing data anywhere in it.
--
-- Every statement is also IDEMPOTENT — `IF NOT EXISTS` throughout — so running
-- this file twice is a no-op the second time. That matters because the project
-- has no migration-tracking table (it has been using `drizzle-kit push`), so
-- the only safe migration is one that does not care whether it has run before.
--
-- Apply with:   node scripts/migrate-affiliates.mjs
-- which wraps the whole file in a single transaction, so a failure halfway
-- through leaves the database exactly as it was.
--
-- `drizzle-kit push` would also produce this schema from src/db/schema.ts, and
-- is fine on a fresh database. This file exists because `push` diffs the live
-- database and, on a database with data in it, can decide that the safest route
-- to a new state involves dropping something. Reviewed, explicit SQL is the
-- right instrument for a production database that holds real payments.
-- ===========================================================================

-- ─── Affiliates ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "affiliates" (
  "id"                   uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name"                 varchar(255) NOT NULL,
  "email"                varchar(255) NOT NULL,
  "password_hash"        text NOT NULL,
  "phone"                varchar(50),
  "referral_code"        varchar(32) NOT NULL,
  "status"               varchar(32) DEFAULT 'pending' NOT NULL,
  "commission_rate_bps"  integer,
  "audience"             text,
  "promotion_plan"       text,
  "website"              varchar(500),
  "bank_name"            varchar(255),
  "bank_account_name"    varchar(255),
  "bank_account_number"  varchar(32),
  "admin_note"           text,
  "status_reason"        text,
  "reviewed_by"          uuid,
  "reviewed_at"          timestamp,
  "terms_accepted_at"    timestamp,
  "last_login_at"        timestamp,
  "created_at"           timestamp DEFAULT now(),
  "updated_at"           timestamp DEFAULT now(),
  CONSTRAINT "affiliates_email_unique" UNIQUE("email"),
  CONSTRAINT "affiliates_referral_code_unique" UNIQUE("referral_code")
);

-- ─── Sessions ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "affiliate_sessions" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "affiliate_id" uuid NOT NULL,
  "token_hash"   text NOT NULL,
  "user_agent"   text,
  "created_at"   timestamp DEFAULT now(),
  "expires_at"   timestamp NOT NULL,
  CONSTRAINT "affiliate_sessions_token_hash_unique" UNIQUE("token_hash")
);

-- ─── Referral clicks ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "referral_clicks" (
  "id"             serial PRIMARY KEY NOT NULL,
  "affiliate_id"   uuid NOT NULL,
  "referral_code"  varchar(32) NOT NULL,
  "attribution_id" uuid,
  "landing_path"   varchar(500),
  "referrer_host"  varchar(255),
  "ip_hash"        varchar(64),
  "user_agent"     text,
  "is_unique"      boolean DEFAULT true NOT NULL,
  "created_at"     timestamp DEFAULT now()
);

-- ─── Referral attributions ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "referral_attributions" (
  "id"                   uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "affiliate_id"         uuid NOT NULL,
  "visitor_token"        varchar(64) NOT NULL,
  "enquiry_ref"          varchar(32) NOT NULL,
  "expires_at"           timestamp NOT NULL,
  "landing_path"         varchar(500),
  "referrer_host"        varchar(255),
  "click_count"          integer DEFAULT 1 NOT NULL,
  "client_name"          varchar(255),
  "client_email"         varchar(255),
  "client_phone"         varchar(50),
  "client_id"            uuid,
  "linked_by"            uuid,
  "linked_at"            timestamp,
  "whatsapp_clicks"      integer DEFAULT 0 NOT NULL,
  "last_enquiry_at"      timestamp,
  "last_enquiry_channel" varchar(32),
  "status"               varchar(32) DEFAULT 'active' NOT NULL,
  "converted_at"         timestamp,
  "admin_note"           text,
  "created_at"           timestamp DEFAULT now(),
  "updated_at"           timestamp DEFAULT now(),
  CONSTRAINT "referral_attributions_visitor_token_unique" UNIQUE("visitor_token"),
  CONSTRAINT "referral_attributions_enquiry_ref_unique" UNIQUE("enquiry_ref")
);

-- ─── Commissions ───────────────────────────────────────────────────────────
-- NOTE the UNIQUE on payment_id. That constraint IS the duplicate-commission
-- guard, and it is the single most important line in this file: without it,
-- two concurrent Paystack webhook deliveries for the same transaction produce
-- two commissions for one payment.
CREATE TABLE IF NOT EXISTS "affiliate_commissions" (
  "id"                      uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "affiliate_id"            uuid NOT NULL,
  "payment_id"              uuid NOT NULL,
  "attribution_id"          uuid,
  "rate_bps"                integer NOT NULL,
  "eligible_amount_subunit" integer NOT NULL,
  "amount_subunit"          integer NOT NULL,
  "currency"                varchar(8) DEFAULT 'NGN' NOT NULL,
  "status"                  varchar(32) DEFAULT 'pending' NOT NULL,
  "source"                  varchar(32) DEFAULT 'paystack' NOT NULL,
  "payment_reference"       varchar(100),
  "milestone"               varchar(32),
  "approved_by"             uuid,
  "approved_at"             timestamp,
  "withdrawal_id"           uuid,
  "reversed_by"             uuid,
  "reversed_at"             timestamp,
  "reversal_reason"         text,
  "created_at"              timestamp DEFAULT now(),
  "updated_at"              timestamp DEFAULT now(),
  CONSTRAINT "affiliate_commissions_payment_id_unique" UNIQUE("payment_id")
);

-- ─── Withdrawals ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "affiliate_withdrawals" (
  "id"                  uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "affiliate_id"        uuid NOT NULL,
  "amount_subunit"      integer NOT NULL,
  "currency"            varchar(8) DEFAULT 'NGN' NOT NULL,
  "status"              varchar(32) DEFAULT 'requested' NOT NULL,
  "bank_name"           varchar(255) NOT NULL,
  "bank_account_name"   varchar(255) NOT NULL,
  "bank_account_number" varchar(32) NOT NULL,
  "requested_at"        timestamp DEFAULT now(),
  "reviewed_by"         uuid,
  "reviewed_at"         timestamp,
  "rejection_reason"    text,
  "transfer_reference"  varchar(100),
  "paid_by"             uuid,
  "paid_at"             timestamp,
  "admin_note"          text,
  "created_at"          timestamp DEFAULT now(),
  "updated_at"          timestamp DEFAULT now()
);

-- ─── Ledger ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "affiliate_ledger" (
  "id"             serial PRIMARY KEY NOT NULL,
  "affiliate_id"   uuid NOT NULL,
  "entry_type"     varchar(32) NOT NULL,
  "amount_subunit" integer NOT NULL,
  "currency"       varchar(8) DEFAULT 'NGN' NOT NULL,
  "source_type"    varchar(32) NOT NULL,
  "source_id"      varchar(100),
  "note"           text,
  "created_by"     uuid,
  "created_at"     timestamp DEFAULT now()
);

-- ─── Settings ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "affiliate_settings" (
  "key"        varchar(64) PRIMARY KEY NOT NULL,
  "value"      text NOT NULL,
  "updated_by" uuid,
  "updated_at" timestamp DEFAULT now()
);

-- ===========================================================================
-- New columns on the EXISTING payments table
-- ---------------------------------------------------------------------------
-- All nullable with no default, so every existing row stays valid and the
-- existing checkout writes exactly the rows it always wrote. `ADD COLUMN IF
-- NOT EXISTS` with a NULL default is a catalogue-only change in Postgres 11+:
-- it does not rewrite the table and does not take a long lock, so it is safe
-- to run against a live database.
-- ===========================================================================
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "affiliate_id"              uuid;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "referral_attribution_id"   uuid;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "attribution_source"        varchar(32);
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "offline_method"            varchar(32);
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "evidence_ref"              varchar(255);
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "recorded_by"               uuid;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "verified_by"               uuid;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "verified_at"               timestamp;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "refunded_at"               timestamp;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "refunded_amount_subunit"   integer;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "refund_reason"             text;

-- ===========================================================================
-- Foreign keys
-- ---------------------------------------------------------------------------
-- Added in a DO block because Postgres has no `ADD CONSTRAINT IF NOT EXISTS`.
-- A duplicate_object exception means the constraint is already there, which on
-- a re-run is the desired state rather than an error.
--
-- ON DELETE behaviour is chosen per relationship and is not uniform:
--
--   CASCADE   on rows that have no meaning without their parent — an
--             affiliate's sessions, clicks and ledger entries.
--   SET NULL  on references to STAFF. Deleting a staff account must never
--             delete a financial record; the record survives with "deleted
--             user" where the name was, which is what an audit trail requires.
-- ===========================================================================
DO $$
BEGIN
  ALTER TABLE "affiliates" ADD CONSTRAINT "affiliates_reviewed_by_users_id_fk"
    FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "affiliate_sessions" ADD CONSTRAINT "affiliate_sessions_affiliate_id_affiliates_id_fk"
    FOREIGN KEY ("affiliate_id") REFERENCES "affiliates"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "referral_clicks" ADD CONSTRAINT "referral_clicks_affiliate_id_affiliates_id_fk"
    FOREIGN KEY ("affiliate_id") REFERENCES "affiliates"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_affiliate_id_affiliates_id_fk"
    FOREIGN KEY ("affiliate_id") REFERENCES "affiliates"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_client_id_clients_id_fk"
    FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_linked_by_users_id_fk"
    FOREIGN KEY ("linked_by") REFERENCES "users"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_affiliate_id_affiliates_id_fk"
    FOREIGN KEY ("affiliate_id") REFERENCES "affiliates"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_payment_id_payments_id_fk"
    FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_attribution_id_referral_attributions_id_fk"
    FOREIGN KEY ("attribution_id") REFERENCES "referral_attributions"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_approved_by_users_id_fk"
    FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_reversed_by_users_id_fk"
    FOREIGN KEY ("reversed_by") REFERENCES "users"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "affiliate_withdrawals" ADD CONSTRAINT "affiliate_withdrawals_affiliate_id_affiliates_id_fk"
    FOREIGN KEY ("affiliate_id") REFERENCES "affiliates"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "affiliate_withdrawals" ADD CONSTRAINT "affiliate_withdrawals_reviewed_by_users_id_fk"
    FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "affiliate_withdrawals" ADD CONSTRAINT "affiliate_withdrawals_paid_by_users_id_fk"
    FOREIGN KEY ("paid_by") REFERENCES "users"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "affiliate_ledger" ADD CONSTRAINT "affiliate_ledger_affiliate_id_affiliates_id_fk"
    FOREIGN KEY ("affiliate_id") REFERENCES "affiliates"("id") ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "affiliate_ledger" ADD CONSTRAINT "affiliate_ledger_created_by_users_id_fk"
    FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "affiliate_settings" ADD CONSTRAINT "affiliate_settings_updated_by_users_id_fk"
    FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- payments -> affiliates. SET NULL: deleting an affiliate must never delete a
-- payment. The money happened; only the attribution is lost.
DO $$
BEGIN
  ALTER TABLE "payments" ADD CONSTRAINT "payments_affiliate_id_affiliates_id_fk"
    FOREIGN KEY ("affiliate_id") REFERENCES "affiliates"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "payments" ADD CONSTRAINT "payments_recorded_by_users_id_fk"
    FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER TABLE "payments" ADD CONSTRAINT "payments_verified_by_users_id_fk"
    FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ===========================================================================
-- Indexes
-- ---------------------------------------------------------------------------
-- Each one backs a query that actually exists in src/lib/affiliate/. The
-- composite ones are ordered equality-first, range-second, which is the order
-- a B-tree can actually use for `WHERE affiliate_id = ? ORDER BY created_at`.
-- ===========================================================================
CREATE INDEX IF NOT EXISTS "affiliates_status_idx"
  ON "affiliates" ("status");
CREATE INDEX IF NOT EXISTS "affiliates_referral_code_idx"
  ON "affiliates" ("referral_code");
CREATE INDEX IF NOT EXISTS "affiliate_sessions_affiliate_idx"
  ON "affiliate_sessions" ("affiliate_id");

CREATE INDEX IF NOT EXISTS "referral_clicks_affiliate_idx"
  ON "referral_clicks" ("affiliate_id", "created_at");
CREATE INDEX IF NOT EXISTS "referral_clicks_attribution_idx"
  ON "referral_clicks" ("attribution_id");

CREATE INDEX IF NOT EXISTS "referral_attributions_affiliate_idx"
  ON "referral_attributions" ("affiliate_id", "created_at");
-- Backs the email fallback in `attributionByEmail()` — the path that credits a
-- referral when a client pays weeks later from a different device.
CREATE INDEX IF NOT EXISTS "referral_attributions_client_email_idx"
  ON "referral_attributions" ("client_email");
CREATE INDEX IF NOT EXISTS "referral_attributions_status_idx"
  ON "referral_attributions" ("status");

CREATE INDEX IF NOT EXISTS "affiliate_commissions_affiliate_idx"
  ON "affiliate_commissions" ("affiliate_id", "created_at");
CREATE INDEX IF NOT EXISTS "affiliate_commissions_status_idx"
  ON "affiliate_commissions" ("status");
CREATE INDEX IF NOT EXISTS "affiliate_commissions_withdrawal_idx"
  ON "affiliate_commissions" ("withdrawal_id");

CREATE INDEX IF NOT EXISTS "affiliate_withdrawals_affiliate_idx"
  ON "affiliate_withdrawals" ("affiliate_id", "requested_at");
CREATE INDEX IF NOT EXISTS "affiliate_withdrawals_status_idx"
  ON "affiliate_withdrawals" ("status");

-- The balance query runs on every dashboard load and every withdrawal request.
CREATE INDEX IF NOT EXISTS "affiliate_ledger_affiliate_idx"
  ON "affiliate_ledger" ("affiliate_id", "created_at");
CREATE INDEX IF NOT EXISTS "affiliate_ledger_source_idx"
  ON "affiliate_ledger" ("source_type", "source_id");

-- On payments: a partial index, because only a tiny fraction of payments are
-- referred and only those rows are ever looked up this way. A partial index is
-- a fraction of the size and keeps writes to unreferred payments untouched.
CREATE INDEX IF NOT EXISTS "payments_affiliate_idx"
  ON "payments" ("affiliate_id") WHERE "affiliate_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "payments_referral_attribution_idx"
  ON "payments" ("referral_attribution_id") WHERE "referral_attribution_id" IS NOT NULL;
-- Backs the "offline payments awaiting verification" queue.
CREATE INDEX IF NOT EXISTS "payments_provider_status_idx"
  ON "payments" ("provider", "status");

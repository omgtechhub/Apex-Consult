-- ============================================================================
-- 0003 — Media library
-- ----------------------------------------------------------------------------
-- Adds the `media` table that backs blog thumbnail uploads (/admin/posts).
--
-- Idempotent throughout, so re-running it is safe and is the normal way to
-- bring a second environment up to date. Applied by:
--
--   npm run media:migrate           apply
--   npm run media:check             report only, change nothing
--
-- See the block comment on `media` in src/db/schema.ts for why image bytes
-- live in Postgres rather than on disk or in a blob service.
-- ============================================================================

CREATE TABLE IF NOT EXISTS media (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename        varchar(255) NOT NULL,
  mime_type       varchar(64)  NOT NULL,
  width           integer      NOT NULL,
  height          integer      NOT NULL,
  size            integer      NOT NULL,
  original_size   integer,
  blur_data_url   text,
  data            bytea        NOT NULL,
  uploaded_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamp DEFAULT now()
);

-- Columns added after the table first shipped. Separate statements so an
-- environment created from the original definition catches up rather than
-- skipping the whole block because the table already exists.
ALTER TABLE media ADD COLUMN IF NOT EXISTS original_size integer;
ALTER TABLE media ADD COLUMN IF NOT EXISTS blur_data_url text;

-- The admin library lists newest-first and never filters. One index on the
-- sort column is the whole access pattern.
CREATE INDEX IF NOT EXISTS media_created_at_idx ON media (created_at DESC);

-- `data` is large and is read only by /api/media/[id], one row at a time by
-- primary key. TOAST already keeps it out of the main heap; this tells
-- Postgres not to waste cycles trying to compress bytes that are already
-- WebP-compressed.
ALTER TABLE media ALTER COLUMN data SET STORAGE EXTERNAL;

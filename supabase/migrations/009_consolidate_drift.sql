-- 009_consolidate_drift.sql
--
-- Bring `knowledge_entries`, `admin_queue`, and `sme_credentials` in line with the
-- production schema so a fresh install (001–008 + 009) reproduces the current
-- running database state.
--
-- Three drift areas this migration consolidates:
--   1. `knowledge_entries.search_tsv` — full-text-search column that exists in
--      production but was never added through a migration.
--   2. `sme_credentials` table — present in production for SME auth, missing
--      from migrations.
--   3. `admin_queue` — production added 9 query-tracking columns while the
--      app still uses the generic signal columns from migration 002.
--
-- All statements are idempotent (IF EXISTS / IF NOT EXISTS guards) so this
-- migration is safe to re-run on the live database.

BEGIN;

-- ============================================
-- 1. knowledge_entries.search_tsv  (BM25 / full-text search column)
-- ============================================
-- DEFAULT expression — computed on INSERT only, not on UPDATE. Matches the
-- existing production column. Not used by current code (no `search_tsv`
-- references in src/), but kept for parity with prod.
ALTER TABLE public.knowledge_entries
  ADD COLUMN IF NOT EXISTS search_tsv tsvector
  DEFAULT (
    setweight(to_tsvector('english', COALESCE(question_framing, '')), 'A') ||
    setweight(to_tsvector('english', COALESCE(synthesized_answer, '')), 'B')
  );

-- ============================================
-- 2. sme_credentials  (email + password for SME login)
-- ============================================
CREATE TABLE IF NOT EXISTS public.sme_credentials (
  email      text PRIMARY KEY,
  password   text NOT NULL,
  created_at timestamptz DEFAULT now()
);

-- ============================================
-- 3. admin_queue — align with production schema
-- ============================================

-- 3a. Preserve / restore legacy generic-signal columns. The admin dashboard
--     and adminQueueApi still read and write these fields, so fresh installs
--     must keep them even when the newer query-tracking fields also exist.
ALTER TABLE public.admin_queue
  ADD COLUMN IF NOT EXISTS signal_type text,
  ADD COLUMN IF NOT EXISTS payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS resolution text;

-- 3b. Add the 9 query-tracking columns that production has.
ALTER TABLE public.admin_queue
  ADD COLUMN IF NOT EXISTS user_query           text,
  ADD COLUMN IF NOT EXISTS user_id              text,
  ADD COLUMN IF NOT EXISTS matched_topic_ids    text[],
  ADD COLUMN IF NOT EXISTS unmatched_topic_text text,
  ADD COLUMN IF NOT EXISTS source_sme_id        uuid,
  ADD COLUMN IF NOT EXISTS source_session_id    uuid,
  ADD COLUMN IF NOT EXISTS resolution_note      text,
  ADD COLUMN IF NOT EXISTS resolved_to_topic_id text,
  ADD COLUMN IF NOT EXISTS resolved_to_sme_id   uuid;

-- 3c. Foreign keys for the three uuid columns above.
--     ALTER TABLE ADD CONSTRAINT has no IF NOT EXISTS, so we guard via pg_constraint.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'admin_queue_source_sme_id_fkey'
  ) THEN
    ALTER TABLE public.admin_queue
      ADD CONSTRAINT admin_queue_source_sme_id_fkey
      FOREIGN KEY (source_sme_id) REFERENCES public.sme_profiles(sme_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'admin_queue_source_session_id_fkey'
  ) THEN
    ALTER TABLE public.admin_queue
      ADD CONSTRAINT admin_queue_source_session_id_fkey
      FOREIGN KEY (source_session_id) REFERENCES public.interview_sessions(session_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'admin_queue_resolved_to_sme_id_fkey'
  ) THEN
    ALTER TABLE public.admin_queue
      ADD CONSTRAINT admin_queue_resolved_to_sme_id_fkey
      FOREIGN KEY (resolved_to_sme_id) REFERENCES public.sme_profiles(sme_id);
  END IF;
END $$;

COMMIT;

-- ============================================
-- POST-CONDITIONS (manual verification)
-- ============================================
-- Verify search_tsv exists:
--   SELECT column_name FROM information_schema.columns
--   WHERE table_name = 'knowledge_entries' AND column_name = 'search_tsv';
--
-- Verify sme_credentials exists:
--   SELECT to_regclass('public.sme_credentials');
--
-- Verify admin_queue has new columns:
--   SELECT column_name FROM information_schema.columns
--   WHERE table_name = 'admin_queue'
--     AND column_name IN ('user_query','source_sme_id','resolved_to_sme_id');
--   Expected: 3 rows
--
-- Verify admin_queue legacy columns are present:
--   SELECT column_name FROM information_schema.columns
--   WHERE table_name = 'admin_queue'
--     AND column_name IN ('signal_type','payload','resolution');
--   Expected: 3 rows

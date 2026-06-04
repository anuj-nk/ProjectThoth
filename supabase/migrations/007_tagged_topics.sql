-- 007_tagged_topics.sql
--
-- Phase 2 of taxonomy redesign: introduce structured `tagged_topics` JSONB
-- alongside the legacy `topics: text[]` column.
--
-- Schema of each element in tagged_topics:
--   {
--     "value":     "Contract Review",        // free-form tag string
--     "dimension": "business_action",        // closed vocab (per-department)
--     "is_core":   true,                     // core expertise vs familiar with
--     "is_new":    false                     // user-introduced (vs LLM- or library-suggested)
--   }
--
-- Per-department dimension vocabularies are defined in the LLM extraction prompts
-- (src/lib/profile-prompts/*). All departments include a catch-all `topic` dimension
-- so any concept that doesn't fit a specific dimension is still captured (no data loss).
--
-- Migration strategy: ADD column with default []. The legacy `topics: text[]` column
-- stays for now — code derives it from tagged_topics on write so legacy reads keep
-- working. A future migration (008) will drop the `topics` column once all callsites
-- have been verified to read `tagged_topics`.

BEGIN;

ALTER TABLE sme_profiles
  ADD COLUMN IF NOT EXISTS tagged_topics jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Helpful index for the combobox autocomplete (existing tags pool):
--   SELECT DISTINCT jsonb_array_elements(tagged_topics)->>'value' FROM sme_profiles
-- becomes much faster with a GIN index on tagged_topics.
CREATE INDEX IF NOT EXISTS sme_profiles_tagged_topics_gin
  ON sme_profiles USING gin (tagged_topics);

COMMIT;

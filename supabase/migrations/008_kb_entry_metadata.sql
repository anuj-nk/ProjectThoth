-- 008_kb_entry_metadata.sql
--
-- Phase 4: per-KB-entry metadata for hybrid pre-filtered retrieval.
--
-- Each knowledge_entries row gets a `metadata jsonb` column inheriting the
-- owning SME's tagged_topics by default. The SME unchecks irrelevant tags
-- during the synthesis-review screen before approving. This avoids both
--   (A) data pollution from blindly inheriting every SME-level tag, and
--   (C) expensive per-entry LLM re-classification.
--
-- Metadata shape:
--   {
--     "department":     "legal",
--     "practice_area":  ["Trade Compliance", "Privacy"],
--     "business_action":["Compliance Audit"],
--     "jurisdiction":   ["EU/GDPR"],
--     "audience":       ["B2B Enterprise"],
--     "topic":          ["Article 39 breach notification"]   -- catch-all
--   }
--
-- Used by /api/v1/query for WHERE pre-filtering before pgvector cosine ranking.

BEGIN;

ALTER TABLE knowledge_entries
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

-- GIN index for fast metadata->>dim lookups + @> containment checks
CREATE INDEX IF NOT EXISTS knowledge_entries_metadata_gin
  ON knowledge_entries USING gin (metadata);

COMMIT;

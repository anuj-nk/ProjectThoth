-- L3 Step D: drop the legacy topic_tag column.
--
-- This column held LLM-emitted snake_case labels per knowledge entry — see
-- the L3 history in CLAUDE.md / ARCHITECTURE.md. It was redundant with
-- metadata.practice_area + metadata.topic (the SME-confirmed taxonomy),
-- and the two diverged whenever the LLM invented tags the SME never
-- approved. Steps A–C migrated readers / writers to `metadata` as the
-- single source of truth. This migration removes the duplicate column.
--
-- Apply order (already enforced by code commits — synthesize routes and
-- kbApi.create stopped touching topic_tag in the same change set):
--   1. Code stops writing topic_tag.
--   2. Code stops reading topic_tag (or reads via getEntryTopics fallback).
--   3. THIS MIGRATION runs → column dropped.
--
-- Before applying in a production-like environment, run
--   scripts/backfill-topic-tag-from-metadata.ts --apply
-- so that anything still reading via the fallback gets the metadata-derived
-- view first. (Safe to skip if all entries already have populated metadata.)

ALTER TABLE public.knowledge_entries
  DROP COLUMN IF EXISTS topic_tag;

-- The GIN index on topic_tag (idx_entries_topic) is dropped automatically
-- when the column it indexes disappears, so no separate DROP INDEX needed.

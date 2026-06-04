-- Path C: structured_content jsonb on knowledge_entries
--
-- synthesized_answer now stores only the SUMMARY line (clean 1-2 sentence
-- answer used for embedding + user-facing answer). Richer structure
-- (key_points, boundaries, route_to_sme, context) lives here as JSONB,
-- consumed by the query path to enrich top-1 KB entry with specific Details.
--
-- Idempotent (IF NOT EXISTS) so migration can run repeatedly without error
-- and from a fresh Supabase project after 001_initial_schema.sql.

ALTER TABLE public.knowledge_entries
  ADD COLUMN IF NOT EXISTS structured_content JSONB NOT NULL DEFAULT '{
    "summary": null,
    "key_points": [],
    "boundaries": null,
    "route_to_sme": null,
    "context": null
  }'::JSONB;

CREATE INDEX IF NOT EXISTS idx_knowledge_entries_structured_content
  ON public.knowledge_entries USING GIN (structured_content);

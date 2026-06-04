-- Add structured retrieval and answer-policy metadata to knowledge entries.
-- This keeps answer text separate from routing/filtering signals.

ALTER TABLE public.knowledge_entries
  ADD COLUMN IF NOT EXISTS retrieval_metadata JSONB NOT NULL DEFAULT '{
    "question_variants": [],
    "keywords": [],
    "entities": [],
    "route_triggers": []
  }'::JSONB,
  ADD COLUMN IF NOT EXISTS answer_policy JSONB NOT NULL DEFAULT '{
    "answer_mode": "answer",
    "sensitivity": "low"
  }'::JSONB;

CREATE INDEX IF NOT EXISTS idx_knowledge_entries_retrieval_metadata
  ON public.knowledge_entries USING GIN (retrieval_metadata);

CREATE INDEX IF NOT EXISTS idx_knowledge_entries_answer_policy
  ON public.knowledge_entries USING GIN (answer_policy);

DROP FUNCTION IF EXISTS public.match_kb_entries(vector(1536), float, int);

CREATE FUNCTION public.match_kb_entries(
  query_embedding vector(1536),
  match_threshold float DEFAULT 0.75,
  match_count int DEFAULT 5
)
RETURNS TABLE (
  entry_id UUID,
  sme_id UUID,
  topic_tag TEXT[],
  question_framing TEXT,
  synthesized_answer TEXT,
  retrieval_metadata JSONB,
  answer_policy JSONB,
  exposable_to_users BOOLEAN,
  status TEXT,
  similarity FLOAT
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    e.entry_id,
    e.sme_id,
    e.topic_tag,
    e.question_framing,
    e.synthesized_answer,
    e.retrieval_metadata,
    e.answer_policy,
    e.exposable_to_users,
    e.status,
    1 - (e.embedding <=> query_embedding) AS similarity
  FROM public.knowledge_entries e
  WHERE e.status = 'approved'
    AND e.embedding IS NOT NULL
    AND 1 - (e.embedding <=> query_embedding) >= match_threshold
  ORDER BY e.embedding <=> query_embedding
  LIMIT match_count;
$$;

-- Project Thoth initial schema.
-- This migration is executable from a fresh Supabase project.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.sme_profiles (
  sme_id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  full_name text NOT NULL,
  email text NOT NULL UNIQUE,
  title text,
  domain text NOT NULL,
  topics jsonb NOT NULL DEFAULT '[]'::jsonb,
  exclusions jsonb NOT NULL DEFAULT '[]'::jsonb,
  routing_preferences jsonb NOT NULL DEFAULT '[]'::jsonb,
  availability text,
  profile_source_input text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_reviewed_at timestamptz,
  next_review_due timestamptz
);

CREATE TABLE IF NOT EXISTS public.interview_sessions (
  session_id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  sme_id uuid REFERENCES public.sme_profiles(sme_id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage = ANY (ARRAY[
    'input_received'::text,
    'extracting'::text,
    'profile_review'::text,
    'boundaries_routing'::text,
    'interview_active'::text,
    'synthesis_review'::text,
    'completed'::text
  ])),
  message_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  draft_profile jsonb,
  draft_entries jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.raw_transcripts (
  transcript_id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  sme_id uuid NOT NULL REFERENCES public.sme_profiles(sme_id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.interview_sessions(session_id) ON DELETE CASCADE,
  messages jsonb NOT NULL,
  uploaded_doc_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  synthesized_entry_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.knowledge_entries (
  entry_id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  sme_id uuid NOT NULL REFERENCES public.sme_profiles(sme_id) ON DELETE CASCADE,
  topic_tag text[] NOT NULL DEFAULT '{}'::text[],
  question_framing text NOT NULL,
  synthesized_answer text NOT NULL,
  retrieval_metadata jsonb NOT NULL DEFAULT '{
    "question_variants": [],
    "keywords": [],
    "entities": [],
    "route_triggers": []
  }'::jsonb,
  answer_policy jsonb NOT NULL DEFAULT '{
    "answer_mode": "answer",
    "sensitivity": "low"
  }'::jsonb,
  supporting_doc_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  exposable_to_users boolean NOT NULL DEFAULT true,
  raw_transcript_id uuid REFERENCES public.raw_transcripts(transcript_id) ON DELETE SET NULL,
  embedding vector(1536),
  status text NOT NULL DEFAULT 'draft'::text CHECK (status = ANY (ARRAY[
    'draft'::text,
    'pending_review'::text,
    'approved'::text,
    'rejected'::text,
    'stale'::text
  ])),
  approved_by_sme_id uuid REFERENCES public.sme_profiles(sme_id) ON DELETE SET NULL,
  approved_at timestamptz,
  next_review_due timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_queue (
  queue_id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  source text NOT NULL CHECK (source IN ('user_query', 'sme_intake')),
  signal_type text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending', 'in_review', 'resolved', 'needs_sme', 'dismissed'
  )),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  assigned_sme_id uuid REFERENCES public.sme_profiles(sme_id),
  topic_guess text,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  duplicate_of uuid REFERENCES public.admin_queue(queue_id),
  occurrence_count int NOT NULL DEFAULT 1 CHECK (occurrence_count > 0),
  last_seen_at timestamptz,
  resolution text,
  resolved_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.materials (
  material_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sme_id uuid NOT NULL REFERENCES public.sme_profiles(sme_id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  file_type text NOT NULL,
  storage_path text NOT NULL,
  status text NOT NULL DEFAULT 'processed',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.query_sessions (
  session_id text PRIMARY KEY,
  context jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_clarification_topic text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sme_domains (
  value text PRIMARY KEY,
  label text NOT NULL,
  category text NOT NULL,
  active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sme_domain_aliases (
  alias text PRIMARY KEY,
  domain_value text NOT NULL REFERENCES public.sme_domains(value) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.sme_topics (
  id text PRIMARY KEY,
  display text NOT NULL,
  domain text NOT NULL REFERENCES public.sme_domains(value) ON DELETE CASCADE,
  aliases text[] NOT NULL DEFAULT '{}',
  parent_id text REFERENCES public.sme_topics(id),
  owner_sme_id uuid REFERENCES public.sme_profiles(sme_id),
  exposable boolean DEFAULT true,
  routing_note text,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_interview_sessions_sme
  ON public.interview_sessions(sme_id);

CREATE INDEX IF NOT EXISTS idx_raw_transcripts_sme
  ON public.raw_transcripts(sme_id);

CREATE INDEX IF NOT EXISTS idx_raw_transcripts_session
  ON public.raw_transcripts(session_id);

CREATE INDEX IF NOT EXISTS idx_knowledge_entries_sme
  ON public.knowledge_entries(sme_id);

CREATE INDEX IF NOT EXISTS idx_knowledge_entries_status
  ON public.knowledge_entries(status);

CREATE INDEX IF NOT EXISTS idx_entries_topic
  ON public.knowledge_entries USING GIN (topic_tag);

CREATE INDEX IF NOT EXISTS idx_knowledge_entries_retrieval_metadata
  ON public.knowledge_entries USING GIN (retrieval_metadata);

CREATE INDEX IF NOT EXISTS idx_knowledge_entries_answer_policy
  ON public.knowledge_entries USING GIN (answer_policy);

CREATE INDEX IF NOT EXISTS idx_admin_queue_status
  ON public.admin_queue(status);

CREATE INDEX IF NOT EXISTS idx_admin_queue_created
  ON public.admin_queue(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_queue_assigned_sme
  ON public.admin_queue(assigned_sme_id);

CREATE INDEX IF NOT EXISTS idx_admin_queue_priority_status
  ON public.admin_queue(priority, status);

CREATE INDEX IF NOT EXISTS idx_admin_queue_occurrence_count
  ON public.admin_queue(occurrence_count DESC);

CREATE INDEX IF NOT EXISTS materials_sme_id_idx
  ON public.materials(sme_id);

CREATE INDEX IF NOT EXISTS idx_sme_topics_domain
  ON public.sme_topics(domain);

CREATE INDEX IF NOT EXISTS idx_sme_topics_exposable
  ON public.sme_topics(domain, exposable);

CREATE INDEX IF NOT EXISTS idx_sme_domains_active
  ON public.sme_domains(active);

CREATE INDEX IF NOT EXISTS idx_sme_domains_category
  ON public.sme_domains(category);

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

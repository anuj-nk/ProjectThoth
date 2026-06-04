-- ============================================
-- 013_user_accounts.sql
-- End-user accounts + chat history for the user-facing app.
-- Separate from sme_profiles / interview data — these are the people who
-- ask Thoth questions, not the experts who answer them.
-- ============================================

-- Registered end users. Passwords are scrypt-hashed at the app layer
-- (format: scrypt$<saltHex>$<hashHex>); we never store plaintext.
CREATE TABLE IF NOT EXISTS public.app_users (
  user_id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  full_name     text NOT NULL,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- One row per conversation in a user's chat history. `messages` is the full
-- ChatMessage[] array as stored client-side; conversation_id mirrors the
-- client-generated id so upserts stay aligned.
CREATE TABLE IF NOT EXISTS public.user_conversations (
  conversation_id uuid PRIMARY KEY,
  user_id         uuid NOT NULL REFERENCES public.app_users(user_id) ON DELETE CASCADE,
  title           text NOT NULL DEFAULT 'New chat',
  messages        jsonb NOT NULL DEFAULT '[]'::jsonb,
  title_locked    boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_conversations_user
  ON public.user_conversations(user_id, created_at DESC);

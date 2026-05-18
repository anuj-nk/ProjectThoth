# Project Thoth — Bonus Fork (chick-fil-b-2)

**Project Thoth** is an AI-powered knowledge management platform built as a proof-of-concept for T-Mobile in partnership with the University of Washington Global Innovation Exchange (GIX). The system captures expert knowledge through structured LLM-driven interviews, organizes it in a two-tier reviewed repository (SME approve → Admin publish), and answers user questions via retrieval-augmented generation — routing to the right human expert when confidence is too low.

This fork (`bonus-thoth-chick-fil-b-2`) targets the **MEZ Legal & Compliance** demo: four SME personas (Trade Compliance, IP, Litigation, Privacy) working under the Multi-Enterprise Compliance Code (MCC) framework, deployed against a 3-layer T-Mobile organizational taxonomy (department → practice area → topic).

> **Disclaimer:** This system surfaces approved expert knowledge with attribution. It does not provide professional advice. All answers are grounded in SME-approved content only; users should consult qualified professionals for legal, compliance, or business decisions.

---

## What's new in this fork (vs. upstream `anuj-nk/ProjectThoth`)

Framework-level fixes (generalize beyond this demo's data):

- **Postgres TEXT[] RPC boundary fix** (`src/lib/supabase.ts` `parsePgTextArray`) — single root cause of the v7 eval's "Postgres array bug cascades to 3 failed capabilities". `topic_tag` arrays now normalize at the API boundary, so downstream LLM prompts, source mapping, and UI rendering all see proper JS arrays instead of raw `"{tag1,tag2}"` strings.
- **`exposable_only` retrieval filter** — user-facing `/api/query` never surfaces entries marked `exposable_to_users=false`, even if their similarity score is high. Closes the tacit-knowledge leak class (e.g. an SME's undocumented 14-day grace period can no longer leak to end users).
- **User-branch routing overhaul** (`src/lib/claude.ts` `handleUserQuery`) — five-rule ladder (useful baseline / safety-critical / SME-owned / out-of-scope / genuinely ambiguous) with dual-action handoff (answer + route owner for active cases), multi-SME mention support, and "declining tacit info ≠ losing topic ownership" rule.
- **Multi-turn conversation history** — `/api/query` accepts `{ messages: [...] }`; combined-recent-turns embedding so short follow-ups ("Article 42" after a clarification) still retrieve the right KB entries.
- **`/api/v1/query` routing-branch hardening** — question-shape pre-filter (catches "Who handles X / I need help" before the threshold check) and top-EXPOSABLE similarity check (instead of "any top-5 exposable") so routing-only entries don't trigger empty "answer" responses with bogus citations.
- **SME synthesis fallback** (`src/app/api/sme/interview/route.ts`) — every SME-declared topic that the interview didn't deeply discuss gets an auto-generated routing-only entry so vector search always lands on the right SME, even for declared topics not in the deep-interview material.
- **Skip + Save interview UX** — button + typed commands (skip for now / skip forever / save & exit) with a skip-state queue, LLM coverage check on revisit, and wrap-up gate that holds back synthesis until pending revisits are resolved.

Operational scripts (in `scripts/`):

- **`auto-onboard.ts`** — end-to-end SME onboarding flow driven by an in-character LLM. `npm run auto-onboard A | B | C | D | ALL`.
- **`approve-drafts.ts`** — cleanup helper that bulk-approves draft KB entries for a given `sme_id`.
- **`backfill-topic-gaps.ts`** — retroactive version of the synthesis fallback; fills declared-topic gaps for existing SMEs.
- **`collect-traces.ts`** — captures `/api/v1/query` traces against a local scenario fixture (`scripts/scenarios.json`) for offline open-coding. Does **not** drive the benchmark — the evaluator hits `/api/v1/*` directly with its own scenarios.
- **`profiles.json`** — four MEZ Trade Compliance personas (Ostroff / Hanada / Patel / Wei) used by `auto-onboard.ts` to populate the demo KB.

> Everything in `scripts/` is offline tooling. The official benchmark evaluator authenticates with `BENCHMARK_API_KEY` and calls the `/api/v1/*` surface directly — it does not read these JSON files. `traces/` is git-ignored so locally captured runs never make it into the repo.

---

## Live Deployment

```
Prototype URL:       https://project-thoth.vercel.app
Benchmark API base:  https://project-thoth.vercel.app/api/v1
Benchmark API key:   0813a6f42677f5136a994a61a007847e6c8854db97a4343ce17a7eca313b32d7
```

---

## Status

| Milestone | Date | Status |
|-----------|------|--------|
| Check-in #1 — Phase 1 complete | May 4, 2026 | ✅ Passed |
| Check-in #2 — Phase 2 | May 18, 2026 | 🔄 In progress |
| Final evaluation | Finals week | ⏳ Planned |

---

## Core Capabilities

Direct mapping to the 8 scored capabilities from the brief.

| # | Capability | Status | Notes |
|---|-----------|--------|-------|
| 1 | **SME Onboarding** | ✅ Working | Free-text paste → LLM profile extraction → persistent `sme_profiles` row. 8-screen guided UI. |
| 2 | **Expert Interview** | ✅ Working | Multi-turn AI interview seeded from domain-specific YAML banks (`general_sme.yaml`, `legal_*.yaml`, etc.). Phase-aware probing (scope → intent → process → blockers → tacit → boundaries → evidence → exposure → wrap-up), memory check to avoid repeats, skip + save UX, synthesis fallback for declared topics not deeply discussed. |
| 3 | **Material Ingestion** | ✅ Working | PDF / TXT upload via `/api/sme/upload` → Supabase Storage. Doc IDs attached to interview session and carried into synthesis. |
| 4 | **Knowledge Synthesis** | ✅ Working | 4–6 structured `knowledge_entries` generated from transcript + materials. Preview shown to SME before approval. |
| 5 | **SME Review & Admin Approval** | ✅ Working | Two-tier gate: SME approve → `pending_review`; Admin publish → `approved` + embedding generated. |
| 6 | **Knowledge-Grounded Q&A** | ✅ Working | pgvector similarity search → LLM answer with cited sources. Confidence threshold env-configurable. |
| 7 | **Clarifying Follow-ups** | ✅ Working | Ambiguous queries return `action: clarified` with a clarifying question before retrieval. |
| 8 | **Routing & Escalation** | ✅ Working | Low-confidence → SME redirect (all relevant candidates surfaced). No-match → Knowledge Gaps inbox for admin follow-up. |

**Additional design considerations from the brief:**

| Consideration | Implementation |
|---------------|----------------|
| Review dates / maintenance cycle | `next_review_due` column on `knowledge_entries`; set to +6 months at admin publish. |
| Controlled source exposure | Raw transcripts (`raw_transcripts` table) are never returned to end users. Only synthesized, approved entries are served via `/api/query`. |

---

## Benchmark API

The standardized REST API lives at `/api/v1/*` and conforms to `docs/specs/api-specification.md`. Authentication: `Authorization: Bearer <BENCHMARK_API_KEY>`.

Every LLM-backed response includes a `usage` object:

```json
{
  "usage": {
    "prompt_tokens": 412,
    "completion_tokens": 183,
    "total_tokens": 595,
    "model": "gpt-oss-20b:free"
  }
}
```

### Endpoint Status

| Method | Path | Capability | Status |
|--------|------|-----------|--------|
| `GET` | `/api/v1/health` | Health check | ✅ Live |
| `POST` | `/api/v1/smes` | 1. SME Onboarding | ✅ Live |
| `GET` | `/api/v1/smes` | 1. List SMEs | ✅ Live |
| `GET` | `/api/v1/smes/{id}` | 1. Get SME | ✅ Live |
| `POST` | `/api/v1/smes/{id}/interviews` | 2. Start Interview | ✅ Live |
| `GET` | `/api/v1/smes/{id}/interviews` | 2. List Interviews | ✅ Live |
| `GET` | `/api/v1/interviews/{id}` | 2. Get Interview | ✅ Live |
| `POST` | `/api/v1/interviews/{id}/turns` | 2. Interview Turn | ✅ Live |
| `POST` | `/api/v1/smes/{id}/materials` | 3. Material Upload | ✅ Live |
| `GET` | `/api/v1/smes/{id}/materials` | 3. List Materials | ✅ Live |
| `POST` | `/api/v1/smes/{id}/knowledge/synthesize` | 4. Synthesis | ✅ Live |
| `GET` | `/api/v1/knowledge` | 5. List Entries | ✅ Live |
| `GET` | `/api/v1/knowledge/{id}` | 5. Get Entry | ✅ Live |
| `PUT` | `/api/v1/knowledge/{id}` | 5. Edit Entry | ✅ Live |
| `POST` | `/api/v1/knowledge/{id}/approve` | 5. SME Approve | ✅ Live |
| `POST` | `/api/v1/knowledge/{id}/admin-approve` | 5. Admin Publish | ✅ Live |
| `POST` | `/api/v1/knowledge/{id}/reject` | 5. Reject | ✅ Live |
| `POST` | `/api/v1/query` | 6, 7, 8. Q&A / Clarify / Route | ✅ Live |
| `POST` | `/api/v1/system/purge` | Benchmark teardown | ✅ Live |
| `POST` | `/api/v1/system/reset` | Benchmark reset | ✅ Live |

> Internal UI routes (`/api/sme/interview`, `/api/query`, `/api/kb/approve`) are separate from benchmark routes and do not require the benchmark key.

---

## Architecture at a Glance

```
┌─────────────────────────────────────────────────┐
│                  Next.js 16                      │
│  ┌─────────────┐  ┌───────────┐  ┌───────────┐  │
│  │  SME UI     │  │  User UI  │  │ Admin UI  │  │
│  │ /sme/       │  │ UserChat  │  │ Dashboard │  │
│  └──────┬──────┘  └─────┬─────┘  └─────┬─────┘  │
│         │               │              │         │
│  ┌──────▼───────────────▼──────────────▼──────┐  │
│  │              API Routes                     │  │
│  │  /sme/onboard  /sme/interview  /sme/upload  │  │
│  │  /kb/approve   /query   /admin/queue        │  │
│  │  /v1/*         (standardized benchmark API)  │  │
│  └──────┬──────────────────────────────────────┘  │
│         │                                         │
│  ┌──────▼──────────────┐  ┌─────────────────────┐ │
│  │   lib/claude.ts     │  │   lib/supabase.ts   │ │
│  │  All LLM calls      │  │  All DB operations  │ │
│  │  (callLLM wrapper)  │  │                     │ │
│  └──────┬──────────────┘  └──────────┬──────────┘ │
└─────────┼──────────────────────────  ┼────────────┘
          │                            │
    ┌─────▼──────┐            ┌────────▼────────┐
    │ OpenRouter  │            │ Supabase Postgres│
    │ (primary)   │            │  + pgvector     │
    │ + Groq      │            │  + Storage      │
    │ (fallback)  │            └─────────────────┘
    └────────────┘
```

**Two-tier approval gate:**
```
SME interview → Synthesis (draft) → SME approval (pending_review)
  → Admin publish (approved + embedding generated) → User Q&A
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full system design, ER diagram, and agentic engineering approach.

---

## Tech Stack

| Layer | Choice | Why |
|-------|--------|-----|
| Framework | Next.js 16 (App Router) | Full-stack, co-located API routes, easy Vercel deploy |
| Language | TypeScript | Type safety across API ↔ DB ↔ UI boundary |
| Styling | Tailwind CSS + custom tokens | Rapid iteration with brand-consistent design system |
| LLM | OpenRouter free models + Groq fallback; interviews prefer `openai/gpt-4.1-mini` | Free default for most flows, paid interview model for stronger follow-up questions |
| Embeddings | OpenAI `text-embedding-3-small` (1536-dim) / HuggingFace fallback | Quality + cost balance |
| Database | Supabase Postgres + pgvector | Managed, vector similarity search built in |
| File storage | Supabase Storage | Integrated with DB auth, generous free tier |
| Deployment | Vercel | Zero-config Next.js, preview URLs, env management |

Full justification in [ARCHITECTURE.md](ARCHITECTURE.md).

---

## Local Development Setup

### Prerequisites

- **Node.js** ≥ 20 (check: `node -v`)
- **npm** ≥ 10 or `pnpm`
- A [Supabase](https://supabase.com) project (free tier is fine)
- API keys: OpenRouter (required), OpenAI or HuggingFace (at least one, for embeddings)

### 1. Clone and install

```bash
git clone https://github.com/your-org/project-thoth.git
cd project-thoth
npm install
# if you hit ERESOLVE: npm install --legacy-peer-deps
```

### 2. Configure environment

```bash
cp .env.example .env.local
```

Open `.env.local` and fill in every **required** key (see §Environment Variables below).

### 3. Supabase setup

In your Supabase project's **SQL Editor**, run the migrations in order:

```bash
# All migration files are in supabase/migrations/
# Run them in filename order (they are numbered)
```

Or paste the contents of each `.sql` file directly into the SQL Editor. This creates:
- `sme_profiles`, `knowledge_entries`, `raw_transcripts`, `interview_sessions`, `admin_queue`
- `admin_queue` powers the Knowledge Gaps inbox: routed-admin questions, unmatched topics, assignment to SMEs, and repeated-question counts.
- The `match_kb_entries` pgvector similarity function

Enable the **pgvector** extension in Supabase: Dashboard → Database → Extensions → `vector`.

Then run this additional migration to enable SME account authentication:

```sql
CREATE TABLE sme_credentials (
  email TEXT PRIMARY KEY,
  password TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE sme_credentials ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service_role_only" ON sme_credentials
  USING (false) WITH CHECK (false);
```

### 4. Seed demo data (optional but recommended for demo)

This fork ships with the four MEZ Trade Compliance personas in `scripts/profiles.json`. The auto-onboard script runs the full end-to-end flow (extract → create → interview → synthesize → SME approve → admin publish) driven by an in-character LLM playing the SME side:

```bash
# Start the dev server first (step 5 below), then in another terminal:
npm run auto-onboard            # = npx tsx scripts/auto-onboard.ts ALL
# or one at a time:
npx tsx scripts/auto-onboard.ts A    # Dr. Lena Ostroff — trade compliance
npx tsx scripts/auto-onboard.ts B    # Marcus Hanada — IP / algorithm registration
npx tsx scripts/auto-onboard.ts C    # Dr. Ananya Patel — dispute resolution
npx tsx scripts/auto-onboard.ts D    # Chen Wei — privacy
```

After onboarding, fill any declared-topic gaps (topics the SME didn't deeply discuss in the interview get auto-generated routing entries):

```bash
npx tsx scripts/backfill-topic-gaps.ts            # all SMEs
npx tsx scripts/backfill-topic-gaps.ts <sme_id>   # one SME
```

### 5. Start the dev server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). You should see the Project Thoth landing page.

**Verify it works:**
1. Type a question in the landing chat box → expect a cited answer or SME redirect
2. Click **"Enter as SME"** (top-right) → Sign Up with email + password → complete the registration flow → Sign In → expect the SME dashboard
3. Click **"Admin →"** in the nav → enter `admin@thoth.com` / `thothadmin` → expect the approval queue

### 6. Run the benchmark API locally

The benchmark API is available at `http://localhost:3000/api/v1/*` with the same key as production.

```bash
# Health check
curl -H "Authorization: Bearer <your-key>" http://localhost:3000/api/v1/health

# Create an SME
curl -X POST http://localhost:3000/api/v1/smes \
  -H "Authorization: Bearer <your-key>" \
  -H "Content-Type: application/json" \
  -d '{"full_name":"Test SME","email":"test@mez-compliance.org","domain":"legal_trade_compliance"}'

# Run the full benchmark smoke test
npx dotenv -e .env.local -- tsx src/scripts/test-benchmark-api.ts
```

---

## Environment Variables

This fork **intentionally commits `.env.local`** with the team's working API keys so the evaluator and any teammate can clone + run without re-collecting credentials. Rotate the keys after the hackathon if needed.

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | Supabase project URL (public, safe to expose) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | Supabase anon key (public, row-level security enforced) |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Supabase service role key — server-only, never expose to client |
| `OPENROUTER_API_KEY` | ✅ | Primary LLM provider. Get from [openrouter.ai](https://openrouter.ai) |
| `OPENAI_API_KEY` | placeholder | Currently **empty**. When provided, `generateEmbedding()` auto-switches from HuggingFace MiniLM (1536-dim padded) to OpenAI `text-embedding-3-small` (native 1536-dim). With OpenAI embeddings, `CONFIDENCE_THRESHOLD` below can be raised from `0.4` back to `~0.65` for higher precision. No code change needed. |
| `HUGGINGFACE_API_KEY` | ✅ | Current embedding provider (`all-MiniLM-L6-v2`, padded to 1536-dim). |
| `GROQ_API_KEY` | optional | LLM fallback when OpenRouter rate-limits. Recommended for reliability |
| `LLM_PROVIDER` | optional | `openrouter` (default) or `groq` |
| `INTERVIEW_MODEL` | optional | OpenRouter model used for interview planning and live interview turns. Defaults to `openai/gpt-4.1-mini` |
| `THOTH_PRODUCTION_MODEL` | optional | Pin a single paid OpenRouter model to bypass the free-model retry chain (rate-limit prone). Currently `openai/gpt-4o-mini` |
| `CONFIDENCE_THRESHOLD` | optional | Float 0–1, default `0.4` for HF MiniLM embeddings. Controls SME routing vs. direct answer in `/api/v1/query` |
| `BENCHMARK_API_KEY` | ✅ | Bearer token the evaluator uses on `/api/v1/*` |

> The HuggingFace MiniLM model is 384-dim natively; `generateEmbedding()` pads to 1536 so it matches the `match_kb_entries(vector(1536))` signature in Supabase. **Do not mix** OpenAI and HuggingFace within a single deployment — re-embed all KB entries when switching.

### Interview Model Budget

Most Project Thoth LLM flows still use the existing free OpenRouter model fallback list. The SME interview path is intentionally stronger: `generateInterviewPlan()` and live interview follow-up turns prefer `INTERVIEW_MODEL`, which defaults to `openai/gpt-4.1-mini`.

As of May 2026, OpenRouter lists `openai/gpt-4.1-mini` at about `$0.40 / 1M input tokens` and `$1.60 / 1M output tokens`. For this app, that usually means:

| Interview usage | Rough budget impact |
|-----------------|---------------------|
| Tailored interview plan | `$0.002-$0.004` |
| First interview question | `$0.001-$0.003` |
| Each follow-up turn | `$0.002-$0.008`, depending on transcript length |
| Typical 8-10 turn SME interview | `$0.02-$0.05` |
| Long 15 turn SME interview | `$0.04-$0.08` |

To limit spend:

- Set OpenRouter account spend limits before demos or classroom testing.
- Keep interviews to the existing 15-turn cap unless there is a clear reason to extend it.
- Lower the interview `maxTokens` values in `src/lib/claude.ts` if responses become too long.
- Set `INTERVIEW_MODEL` to a free OpenRouter model, such as `openai/gpt-oss-20b:free`, when running bulk testing.
- Avoid repeatedly restarting interviews for the same SME/topic; each start generates a new plan and first question.

---

## Project Structure

```
project-thoth/
├── src/
│   ├── app/
│   │   ├── page.tsx                  # Landing (chat input) + User/SME/Admin app shell
│   │   ├── sme/
│   │   │   ├── login/page.tsx        # SME Sign In / Sign Up page
│   │   │   └── register/page.tsx     # 8-screen SME onboarding UI (Suzy)
│   │   └── api/
│   │       ├── sme/
│   │       │   ├── auth/route.ts     # SME account sign-up / sign-in
│   │       │   ├── onboard/route.ts  # Profile extraction from free text
│   │       │   ├── interview/route.ts# Interview orchestrator (start/turn/synthesize)
│   │       │   ├── parse-resume/route.ts # PDF/TXT extraction for profile input
│   │       │   └── upload/route.ts   # Material upload → Supabase Storage
│   │       ├── kb/
│   │       │   └── approve/route.ts  # Two-tier approval + embedding generation
│   │       ├── query/route.ts        # User Q&A, clarification, routing
│   │       ├── admin/
│   │       │   ├── auth/route.ts     # Admin credential check (hardcoded for PoC)
│   │       │   └── queue/route.ts    # Knowledge Gaps inbox actions
│   │       └── v1/                   # Standardized benchmark API (all 8 capabilities)
│   ├── components/
│   │   ├── user/UserChat.tsx         # User Q&A interface (Iris)
│   │   ├── sme/SMEOnboarding.tsx     # Interview + synthesis review UI (Suzy)
│   │   └── admin/AdminDashboard.tsx  # Approval queue UI (Anuj)
│   ├── lib/
│   │   ├── claude.ts                 # All LLM prompts + callLLM() wrapper (Anuj)
│   │   └── supabase.ts               # All DB operations (Anuj + Iris)
│   ├── types/index.ts                # Shared TypeScript types
│   ├── data/seed_questions/          # YAML interview question banks (Lewis)
│   └── scripts/                      # Dev + test scripts (interview, synthesis, seeding)
├── supabase/migrations/              # SQL schema + pgvector setup
├── docs/
│   ├── instruction.md                # Project brief (read-only)
│   ├── Project_Thoth_PRD.md          # Full PRD
│   └── specs/data_schema.yaml        # DB schema spec

├── ARCHITECTURE.md                   # System design, ER diagram, stack justification
├── CLAUDE.md                         # AI agent instructions (strict field name rules)
└── .env.example                      # Environment variable template
```

---

## Running the Demo

Three personas, three entry points — all from [http://localhost:3000](http://localhost:3000) (or the production URL).

| Persona | Entry | What to show |
|---------|-------|-------------|
| **New employee / User** | Type a question in the landing chat box | Cited KB answer with sources; unknown question → SME redirect card |
| **SME** | Click **"Enter as SME"** (top-right) → `/sme/login` | Sign Up → registration wizard (paste bio / upload resume → AI profile extraction → review → interview → synthesize) → Sign In → SME dashboard (review drafts, start new interview) |
| **Admin** | Click **"Admin →"** in nav → enter credentials | `admin@thoth.com` / `thothadmin` → approval queue → publish entry (triggers embedding) or reject |

See the [Demo Script](docs/demo-script.md) for the full step-by-step walkthrough of all 8 capabilities in sequence.

---

## Team and Ownership

Upstream contributors (from `anuj-nk/ProjectThoth`):

| Area | Owner | Files |
|------|-------|-------|
| LLM prompts, interview orchestration, synthesis | **Anuj** | `lib/claude.ts`, `api/sme/interview/`, `api/kb/approve/`, `AdminDashboard.tsx` |
| User Q&A interface | **Iris** | `components/user/UserChat.tsx`, `lib/supabase.ts` (shared) |
| SME onboarding UI, interview UI | **Suzy** | `components/sme/SMEOnboarding.tsx`, `app/sme/register/` |
| Seed questions, domain knowledge | **Lewis** | `data/seed_questions/*.yaml` |

Bonus-fork additions (`bonus-thoth-chick-fil-b-2`):

| Area | Files |
|------|-------|
| Postgres `TEXT[]` boundary + retrieval helpers | `src/lib/supabase.ts` |
| User-branch routing overhaul + multi-turn history + dual-action | `src/lib/claude.ts`, `src/app/api/query/route.ts`, `src/types/index.ts`, `src/components/user/UserChat.tsx` |
| `/api/v1/query` routing-branch hardening | `src/app/api/v1/query/route.ts` |
| SME synthesis fallback + Skip+Save interview UX | `src/app/api/sme/interview/route.ts`, `src/lib/interview-seeds.ts`, `src/app/sme/register/page.tsx` |
| 3-layer T-Mobile org taxonomy (department → practice area → topic) | `supabase/migrations/006_t_mobile_practice_areas.sql`, `src/lib/taxonomy-db.ts`, `src/app/api/taxonomy/route.ts` |
| Operational scripts | `scripts/auto-onboard.ts`, `scripts/approve-drafts.ts`, `scripts/backfill-topic-gaps.ts`, `scripts/collect-traces.ts`, `scripts/profiles.json` |

---

## Documentation

| Document | Description |
|----------|-------------|
| [ARCHITECTURE.md](ARCHITECTURE.md) | System design, ER diagram, tech stack justification, agentic approach |
| [docs/demo-script.md](docs/demo-script.md) | Step-by-step demo walkthrough for all 8 capabilities |
| [docs/production-recommendations.md](docs/production-recommendations.md) | Security, scale, multi-tenancy, cost estimation for real deployment |
| [docs/effort-log.md](docs/effort-log.md) | Kanban board / hours log |
| [docs/Project_Thoth_PRD.md](docs/Project_Thoth_PRD.md) | Full product requirements document |
| [docs/specs/api-specification.md](docs/specs/api-specification.md) | Benchmark API contract (request/response schemas) |

---

## Test Scripts

`.env.local` is committed in this fork, so most scripts work without a `dotenv -e` prefix — Next.js + tsx pick it up automatically. Where they don't, prefix with `set -a && source ./.env.local && set +a &&`.

```bash
# End-to-end auto-onboarding for all four MEZ personas
npm run auto-onboard

# Backfill declared-topic gaps after onboarding
npx tsx scripts/backfill-topic-gaps.ts

# Re-approve drafts if /api/kb/approve hiccupped during auto-onboard
npx tsx scripts/approve-drafts.ts <sme_id>

# Capture /api/v1/query traces against scripts/scenarios.json (JSONL → traces/)
API_BASE=http://localhost:3000/api/v1 npm run collect-traces

# Multi-turn-only slice
npm run collect-traces:multi
```

Full E2E sequence: start the dev server (`npm run dev`), then `npm run auto-onboard`, then `npx tsx scripts/backfill-topic-gaps.ts`. The KB now has ~33 entries (19 synthesized + 14 routing fallbacks) covering all four SMEs' declared topics.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `All models failed` | OpenRouter rate-limited — Groq fallback kicks in if `GROQ_API_KEY` is set |
| `401 Unauthorized` (scripts) | Missing `npx dotenv -e .env.local --` prefix — env vars not loaded |
| `match_kb_entries not found` | Run migrations in Supabase SQL Editor (`supabase/migrations/`) |
| `column does not exist` | Run the full schema SQL in Supabase SQL Editor |
| `No embedding provider` | Add `OPENAI_API_KEY` or `HUGGINGFACE_API_KEY` to `.env.local` |
| `npm install` fails with ERESOLVE | Use `npm install --legacy-peer-deps` |
| Embedding dimension mismatch | Do not mix OpenAI (1536-dim) and HuggingFace (384-dim) after initial setup |

---

## Disclaimer and Acknowledgments

**This system surfaces approved expert knowledge with attribution. It does not provide professional advice.** Answers are generated from SME-reviewed content only and must not be relied upon for legal, regulatory, compliance, medical, or financial decisions. Users should consult qualified professionals for any decision of consequence.

Project Thoth is a proof-of-concept academic prototype developed as part of the University of Washington GIX curriculum. It is not a T-Mobile production system. Sponsored by T-Mobile as part of the GIX × T-Mobile industry partnership program. The MEZ / MCC compliance scenarios used in the demo are fictional and constructed solely to exercise multi-SME routing patterns.

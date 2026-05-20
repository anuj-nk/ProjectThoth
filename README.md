# Suzy's eval branch — 5/18 summary

[Live deployment app link](https://bonus-thoth-chick-fil-b-2.vercel.app/ "Project Thoth — bonus fork")

Branch `Suzy_eval_5.18`. Forked from `main` after Lewis's domain-shift + structure work and Iris's frontend baseline. Everything here is **on top of** those — no taxonomy / domain reshuffling, no design-system changes. Focus: user-branch evaluation prep for check-in #2.

---

## TL;DR

| Layer | What changed |
|---|---|
| Retrieval boundary | Fixed the Postgres `TEXT[]` cascade that was silently breaking 3 capabilities since v7 |
| User-branch routing (`/api/query` + `lib/claude.ts`) | New 5-rule routing ladder, dual-action handoff for active cases, multi-turn history, tacit-leak guard, hardened JSON output contract |
| `/api/v1/query` (benchmark surface) | Question-shape pre-filter + top-EXPOSABLE similarity check to stop routing-only entries triggering empty "I don't have that info" answers |
| SME-branch | Synthesis fallback: every SME-declared topic that the interview didn't cover gets an auto-generated routing entry, so vector search always lands on the right SME |
| Frontend (Iris's territory) | Tiny, surgical changes — listed in detail below |
| Scripts + demo data | `auto-onboard.ts`, `backfill-topic-gaps.ts`, `approve-drafts.ts`, plus 4 MEZ SME personas in `profiles.json` |
| Config | `.env.local` intentionally committed (placeholders + working keys); `.gitignore` updated |

---

## For the teammate who did the domain shift + structure (Anuj)

I did NOT touch:
- The 3-layer T-Mobile org taxonomy (`sme_domains.parent_value` + `sme_topics.parent_id`)
- Migration `006_t_mobile_practice_areas.sql`
- The MEZ persona definitions in `docs/`

I DID layer onto your work:
- `src/lib/taxonomy-db.ts` extended a bit: `getTopicsByDomainFromDb` now expands a department-level domain to all child practice areas (so an SME registered at the department level still sees practice-area-aware topic suggestions); LLM semantic-match fallback added after the exact / alias / partial cascade.
- The profile-extraction LLM prompt now sees the structured hierarchy (`DomainEntry[]` with `parent_value`) and is told to prefer the most specific practice area; department-level only when the SME is explicitly cross-functional.

Net effect: SMEs registering with paraphrased topic names (e.g. "algo protection filings") get correctly normalized to canonical topic IDs (e.g. `article_33_algorithm_registration`).

If you ever change the taxonomy schema again, the only thing in this branch that depends on it is `taxonomy-db.ts` + the synthesis fallback in `src/app/api/sme/interview/route.ts` (which reads `sme_profiles.topics`). Both will keep working as long as `topics` stays a `text[]` of topic IDs.

---

## For the teammate on frontend (Iris)

I touched two files in your area. Both are additive, no design-token changes, no layout breakage.

**`src/components/user/UserChat.tsx`**
- Extracted the routed-SME expert card into a reusable `ExpertCard` component so it can be rendered for two cases with different copy:
  - `action === 'routed_sme'` → existing behaviour, eyebrow says "Routed to Expert"
  - `action === 'answered' && also_route_sme` → new dual-action card under the answer, eyebrow "For your active case, contact", with the routing reason as sub-text
- Added two display helpers: `humanizeTag(snake_case)` → "Snake Case", and `stripLeakedTags(text)` → defensive strip for any `{topic_tag}` placeholder the LLM might emit. Both are pure functions at the bottom of the file.
- The `routed_admin` rendering used to show two near-duplicate prose blocks (bubble + card). Collapsed the card to a single inline "ⓘ Logged for admin review" badge; the bubble now carries the LLM's `routing_reason` so the user understands WHY no SME covers their question.
- `sendMessageText` now sends `{ messages: [...] }` (recent 4 prior turns + the new message) so the backend can handle multi-turn clarification. Backwards compatible — the API still accepts the legacy `{ question }` shape.

**`src/app/sme/register/page.tsx`** (the interview screen)
- Added two buttons to the left of the input bar: **"Skip for now"** and **"Save & exit"**. ("Skip forever" still works via typed input — `skip forever` / `never ask this` — but isn't a button to keep the UI calm.)
- `saveAndExit()` posts to `/api/sme/interview { action: 'save_exit' }`, stashes the `interview_id` in localStorage, and redirects to `/sme/login?saved=1`. SME can resume from their dashboard.
- Hint text at the bottom: "Tip: type `skip forever` to permanently drop a question."

No CSS or token changes. The buttons reuse the existing button styles in that file.

If you want to wire a separate "resume interview" affordance on the SME dashboard / login page, the localStorage key is `thoth_saved_interview_id` and the server-side state stage is `paused`.

---

## What actually moved the needle for the user branch

Listed roughly in order of expected eval impact (most important first):

1. **`parsePgTextArray` boundary fix** (`src/lib/supabase.ts`). Postgres `TEXT[]` returned via RPC arrives as a literal string like `"{a,b}"`, not a JS array. Every downstream consumer (LLM prompt rendering, source mapping, UI display) silently failed `Array.isArray` checks. This is what was raw-`{topic_tag}`-leaking in the UI source list, AND it was making the `sources_used` → `exposable_to_users` look-up always default to `false`. Almost certainly the same Postgres array bug noted in the v7 eval as "cascades to 3 failed capabilities." Affects both `/api/query` and `/api/v1/query`.

2. **SME synthesis fallback** (`src/app/api/sme/interview/route.ts`). Every SME interview only drills into one focal topic deeply; the other declared topics stay invisible to vector search. The route now diffs `sme_profiles.topics` against the topic_tags actually generated, and auto-creates one routing-only entry (`exposable_to_users=false`) per gap. Same idempotent logic in the retroactive script `scripts/backfill-topic-gaps.ts`. After running that, the 4 demo SMEs cover all 19 declared topics (was 9 of 19).

3. **User-branch routing prompt rewrite** (`src/lib/claude.ts` `buildQueryPrompt`). New 5-rule ladder:
   - useful baseline → `answered` + caveat sentence + `also_route_sme_email`
   - safety-critical missing → `routed_sme`
   - no baseline + SME owns → `routed_sme`
   - no baseline + no SME → `routed_admin` with one-sentence reason
   - genuinely ambiguous → `clarified`
   And explicit guardrails: dual-action markers must be in the CURRENT user message (not history); declining tacit info ≠ losing topic ownership; positive phrasing ("starts when X is confirmed") over negative ("only after X").

4. **Hardened JSON output contract**. Big prompt growth was pushing the LLM into emitting prose instead of JSON for some queries, which silently fell back to `routed_admin / confidence 0`. The format spec now lives at the very end of the prompt with an explicit "your ENTIRE response must be JSON, no prose, no markdown" block and a "start with `{`" instruction. Fixed a class of silent fallbacks.

5. **`/api/v1/query` routing-branch hardening** (`src/app/api/v1/query/route.ts`).
   - Question-shape pre-filter: regex catches "Who handles X", "I need help with", "Tell me about X" patterns and forces the routing path even with high similarity. Stops "Who handles tribunal filings?" from being answered as a fact.
   - Top-EXPOSABLE similarity check: the answer path now requires the *top-scoring exposable entry* to clear the threshold, not just any top-5 entry. Otherwise a high-sim routing-only entry combined with a low-sim public entry triggered misleading empty "I don't have that info" answers with citations to an irrelevant entry.

6. **Multi-turn history**. `/api/query` accepts `{ messages: [...] }`. Combined-recent-user-turns embedding so short follow-ups ("Article 42" after a clarification) still retrieve the right KB entries. History is folded into the system prompt as a "CONVERSATION SO FAR" block — kept the LLM message format as a single user message that triggers JSON, so the JSON contract is preserved. Budget: default 4 turns, hard cap 6.

---

## State of the KB after this branch

| SME | Declared topics | Substantive entries | Routing-only entries | Coverage |
|---|---|---|---|---|
| Dr. Lena Ostroff (trade compliance) | 4 | 5 | 3 | 4/4 ✓ |
| Marcus Hanada (IP) | 4 | 5 | 2 | 4/4 ✓ |
| Dr. Ananya Patel (litigation) | 5 | 5 | 4 | 5/5 ✓ |
| Chen Wei (privacy) | 6 | 4 | 5 | 6/6 ✓ |
| **Total** | 19 | 19 | 14 | **19/19** |

Two Hanada entries (`algorithm_registration_process`, `common_misunderstandings_algorithm_registration`) were demoted from `exposable_to_users=true` to `false` because they contained an undocumented "14-day grace period" that the SME persona explicitly flagged as tacit / internal-only. That fact must NOT surface to end users; the synthesis prompt now detects this kind of tacit cue going forward, but the existing entries needed a manual demote.

Two entries were also rewritten + re-embedded for clearer wording:
- `mez_tribunal_filing_process` now includes "non-negotiable" and "default judgment" risk framing for the Article 42 deadline
- `common_misunderstandings_breach_notification` reworded "only after confirming" → "when the security team confirms" to avoid sounding like "wait to confirm"

One new entry was added by hand: `article_34_trade_secret_baseline` (Hanada). Article 34 wasn't in his interview transcript so there was no synthesis source; this gives the system a safe public baseline ("requires reasonable secrecy measures...") plus a Hanada handoff for specifics.

---

## Open issues / known ceiling

These are real failures that didn't get fixed in this branch — not because they're hard, but because they're upstream of where I was working:

- **No Wei substance for Article 36 (bundled consent), Article 37 (pseudonymized vs anonymized), Article 41 (PIA)**. Routing-only entries direct users to Wei correctly, but there's no public KB content for these articles. Real fix: re-run Wei's interview specifically on these three topics. Auto-onboard supports this — just edit Wei's `topic` field in `profiles.json` to a different focal topic and re-run.
- **Multi-turn pronoun resolution (MT01-style)**. When a user says "Does that change if..." referencing a fact from a prior turn, the LLM in the routing path occasionally asks "what does 'that' refer to" instead of using the visible conversation history. Probably needs a small additional rule in the routing-path system prompt that says "if the question contains a pronoun and CONVERSATION SO FAR has a clear referent, resolve it before deciding action."

## Embedding provider — OpenRouter (single gateway)

Switched the embedding path from HuggingFace MiniLM to OpenAI `text-embedding-3-small` **routed via OpenRouter** (the same key already used for chat). This eliminates the need for a separate OpenAI or HuggingFace key: `OPENROUTER_API_KEY` alone powers chat AND embeddings. `generateEmbedding()` in `src/lib/claude.ts` prefers OpenRouter when available, with OpenAI direct and HuggingFace kept as fallbacks if someone wants to bypass OpenRouter. All 33 KB entries were re-embedded with `scripts/reembed-all.ts` after the switch — different providers live in different vector spaces, so a re-embed is mandatory when changing.

---

## How to verify locally

```bash
# 1. Pull this branch (env.local is in the repo)
git clone -b Suzy_eval_5.18 https://github.com/anuj-nk/ProjectThoth.git
cd ProjectThoth/chick
npm install --legacy-peer-deps

# 2. Start the dev server
npm run dev

# 3. (Optional) If the Supabase DB doesn't already have the four SMEs,
#    run auto-onboard. Otherwise skip — the DB is already populated.
npm run auto-onboard          # adds all four
npx tsx scripts/backfill-topic-gaps.ts   # fills declared-topic gaps

# 4. Manual UI walk-through
#    Open http://localhost:3000 and try:
#      - "How long is the lead time for a Category B encryption hardware transfer to a Tier-2 partner zone?"
#      - "We got an Article 42 dispute notice this morning. How long do we have to respond?"
#      - "What's the informal way to speed up an Article 14 review?"   ← should NOT leak tacit info
#      - "What is the tax treatment of an MEZ partnership?"            ← should route to admin with reason
#      - "What's the response window?"  →  reply "Article 42"          ← multi-turn

# 5. (Optional) Trace capture for offline open-coding — not the official eval
API_BASE=http://localhost:3000/api/v1 npm run collect-traces
```

The official benchmark evaluator authenticates with `BENCHMARK_API_KEY` and hits `/api/v1/*` directly — it does NOT read any of the scripts/ JSON fixtures. `traces/` is git-ignored so local trace runs stay out of the repo.

---

## Commit map (5 commits on top of P8/P9)

```
cecee41 docs(readme): drop hype eval score; clarify scripts/ are offline tooling
573038f docs(readme): refresh for MEZ legal demo + bonus-fork additions
b8064e6 chore(config): track .env.local with team API keys; OpenAI key as placeholder
0f7d368 feat(scripts): auto-onboard, approve-drafts, backfill-topic-gaps + 4 MEZ personas
9c02436 feat(sme-branch): declared-topic gap fallback, skip+save UX, tacit-aware synthesis
696739e feat(user-branch): multi-turn history, dual-action routing, tacit-leak guard
1c5412f fix(retrieval): repair Postgres TEXT[] cascade + harden v1 routing branch
```

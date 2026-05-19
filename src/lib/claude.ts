// ============================================
// PROJECT THOTH - LLM Client
// Provider order: OpenRouter free → Groq fallback
// ============================================

import { buildAdaptiveInterviewPrompt } from '@/lib/interview-seeds'

export type LlmUsage = {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  model: string
}

export type LlmResponse = {
  text: string
  usage: LlmUsage
}

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY!
const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1'
const GROQ_API_KEY = process.env.GROQ_API_KEY
const GROQ_BASE_URL = 'https://api.groq.com/openai/v1'

// OpenRouter free models — tried in order
const FREE_MODELS = [
  'google/gemma-4-31b-it:free',
  'google/gemma-3-27b-it:free',
  'meta-llama/llama-3.3-70b-instruct:free',
  'meta-llama/llama-3.1-8b-instruct:free',
  'microsoft/phi-4:free',
  'qwen/qwen3-8b:free',
  'google/gemma-3-12b-it:free',
  'openai/gpt-oss-20b:free',
]

// Paid interview model. Keep other flows on free/fallback routing unless they
// explicitly opt into this model.
export const INTERVIEW_MODEL = process.env.INTERVIEW_MODEL || 'openai/gpt-4.1-mini'

// Groq models — fast reliable fallback
const GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'mixtral-8x7b-32768',
]

// Set THOTH_PRODUCTION_MODEL in .env.local to pin a single paid model and
// skip the free-model retry chain (which gets rate-limited at peak times).
// Examples: 'openai/gpt-4o-mini', 'anthropic/claude-sonnet-4-5', 'google/gemini-flash-1.5'
// null (env unset) = fall back to free-model chain (rate-limit prone)
const PRODUCTION_MODEL: string | null = process.env.THOTH_PRODUCTION_MODEL || null

// ============================================
// TYPES (matching actual DB schema)
// ============================================
export interface SMERow {
  sme_id: string
  full_name: string
  email: string
  title?: string
  domain: string
  topics: string[]
  exclusions: string[]
  routing_preferences: any[]
  availability?: string
}

export interface KBRow {
  entry_id: string
  sme_id: string
  topic_tag: string | string[]
  question_framing: string
  synthesized_answer: string
  exposable_to_users: boolean
  status: string
  similarity?: number
}

export interface QueryResult {
  action: 'answered' | 'clarified' | 'routed_sme' | 'routed_admin'
  answer?: string
  clarifying_question?: string
  routed_sme?: SMERow
  routed_smes?: SMERow[]
  // Dual-action handoff — populated when action='answered' AND the user's
  // current message describes an active/in-progress case. Mirrors the field
  // on the canonical QueryResult in src/types/index.ts.
  also_route_sme?: SMERow
  routing_reason?: string
  kb_entries_used: string[]
  confidence_score: number
  sources?: { topic_tag: string; exposable_to_users: boolean }[]
}

export interface InterviewMessage {
  role: 'sme' | 'assistant'
  content: string
  timestamp?: string
}

// ============================================
// LOW-LEVEL CALLERS
// ============================================
async function callOpenRouterModel(
  model: string,
  systemPrompt: string,
  messages: { role: 'user' | 'assistant'; content: string }[],
  maxTokens: number
): Promise<{ text: string; usage: LlmUsage }> {
  const response = await fetch(`${OPENROUTER_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
      'X-Title': 'Project Thoth'
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      temperature: 0.3,
      messages: [{ role: 'system', content: systemPrompt }, ...messages]
    })
  })

  if (response.status === 429) throw new Error('rate limited')
  if (!response.ok) throw new Error(`HTTP ${response.status}`)

  const data = await response.json()
  if (data.error) throw new Error(data.error.message)

  const content = data.choices?.[0]?.message?.content || ''
  if (!content) throw new Error('empty response')

  const usage: LlmUsage = {
    prompt_tokens: data.usage?.prompt_tokens ?? 0,
    completion_tokens: data.usage?.completion_tokens ?? 0,
    total_tokens: data.usage?.total_tokens ?? 0,
    model,
  }
  return { text: content, usage }
}

async function callGroqModel(
  model: string,
  systemPrompt: string,
  messages: { role: 'user' | 'assistant'; content: string }[],
  maxTokens: number
): Promise<{ text: string; usage: LlmUsage }> {
  const response = await fetch(`${GROQ_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${GROQ_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      temperature: 0.3,
      messages: [{ role: 'system', content: systemPrompt }, ...messages]
    })
  })

  if (response.status === 429) throw new Error('rate limited')
  if (!response.ok) throw new Error(`HTTP ${response.status}`)

  const data = await response.json()
  if (data.error) throw new Error(data.error.message)

  const content = data.choices?.[0]?.message?.content || ''
  if (!content) throw new Error('empty response')

  const usage: LlmUsage = {
    prompt_tokens: data.usage?.prompt_tokens ?? 0,
    completion_tokens: data.usage?.completion_tokens ?? 0,
    total_tokens: data.usage?.total_tokens ?? 0,
    model,
  }
  return { text: content, usage }
}

// ============================================
// CORE CALLER: OpenRouter → Groq fallback
// ============================================
export async function callLLM(
  systemPrompt: string,
  messages: { role: 'user' | 'assistant'; content: string }[],
  maxTokens: number = 800,
  preferredModel?: string
): Promise<LlmResponse> {
  if (PRODUCTION_MODEL) {
    return callOpenRouterModel(PRODUCTION_MODEL, systemPrompt, messages, maxTokens)
  }

  const errors: string[] = []
  const openRouterModels = preferredModel
    ? [preferredModel, ...FREE_MODELS.filter(m => m !== preferredModel)]
    : FREE_MODELS

  // Try OpenRouter free models
  for (const model of openRouterModels) {
    try {
      console.log(`[Thoth] Trying OpenRouter: ${model}`)
      const result = await callOpenRouterModel(model, systemPrompt, messages, maxTokens)
      console.log(`[Thoth] Success: ${model}`)
      return result
    } catch (err: any) {
      errors.push(`OpenRouter/${model}: ${err.message}`)
      continue
    }
  }

  // Fall back to Groq
  if (GROQ_API_KEY) {
    console.log('[Thoth] All OpenRouter models failed — falling back to Groq...')
    for (const model of GROQ_MODELS) {
      try {
        console.log(`[Thoth] Trying Groq: ${model}`)
        const result = await callGroqModel(model, systemPrompt, messages, maxTokens)
        console.log(`[Thoth] Success (Groq): ${model}`)
        return result
      } catch (err: any) {
        errors.push(`Groq/${model}: ${err.message}`)
        continue
      }
    }
  }

  throw new Error(`All models failed:\n${errors.join('\n')}`)
}

// Backwards-compatible shim: returns just the text string
async function askLLMText(
  systemPrompt: string,
  messages: { role: 'user' | 'assistant'; content: string }[],
  maxTokens?: number,
  preferredModel?: string
): Promise<string> {
  return (await callLLM(systemPrompt, messages, maxTokens, preferredModel)).text
}

// ============================================
// HELPER: Parse JSON safely from LLM output
// ============================================
function parseJSON<T>(text: string, fallback: T): T {
  try {
    const cleaned = text
      .replace(/^```json\s*/im, '')
      .replace(/^```\s*/im, '')
      .replace(/\s*```$/im, '')
      .trim()

    const start = cleaned.search(/[[{]/)
    const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'))

    if (start === -1 || end === -1) return fallback
    return JSON.parse(cleaned.slice(start, end + 1))
  } catch {
    return fallback
  }
}

// ============================================
// PROMPT: SME PROFILE EXTRACTOR (A2)
// ============================================
export const PROFILE_EXTRACTION_SYSTEM_PROMPT = `You are a profile extraction assistant for Project Thoth.

Given raw input text (URL, email signature, job description, or free text), extract a structured SME profile.

Return ONLY valid JSON. No markdown, no prose, no code blocks.

Required format:
{
  "full_name": "string",
  "email": "string or null",
  "title": "string or null",
  "domain": "one of: academics | career_services | facilities | prototyping_lab | admissions | it_purchasing | student_wellbeing | other",
  "topics": ["array of specific topics this person owns"],
  "exclusions": ["array of topics this person does NOT own"],
  "routing_preferences": [{"channel": "teams|email|scheduling_link|in_person", "priority": 1}],
  "availability": "free text availability notes or null",
  "confidence_notes": {
    "full_name": "high|medium|low",
    "domain": "high|medium|low",
    "topics": "high|medium|low",
    "exclusions": "high|medium|low"
  }
}

Rules:
- Use exact domain values listed above
- If a field is uncertain, mark it low confidence — do NOT fabricate
- topics should be specific (e.g. "equipment access process" not just "operations")
- exclusions are topics this person explicitly does NOT own`

type DomainOption = { value: string; label: string; parent_value?: string | null }

function buildProfileExtractionPrompt(domains?: DomainOption[] | string[]): string {
  if (!domains?.length) return PROFILE_EXTRACTION_SYSTEM_PROMPT

  // Back-compat: accept legacy string[] form, fall back to a flat list.
  if (typeof domains[0] === 'string') {
    const flat = (domains as string[]).join(' | ')
    return PROFILE_EXTRACTION_SYSTEM_PROMPT
      .replace(
        '"domain": "one of: academics | career_services | facilities | prototyping_lab | admissions | it_purchasing | student_wellbeing | other"',
        `"domain": "one of: ${flat}"`,
      )
      .replace('- Use exact domain values listed above', `- Use exact domain values listed above: ${flat}`)
  }

  // Structured form: build a hierarchical view so the LLM understands which
  // values are departments (Layer 1) and which are practice areas (Layer 2).
  const list = domains as DomainOption[]
  const departments = list.filter(d => !d.parent_value)
  const childrenByDept: Record<string, DomainOption[]> = {}
  for (const d of list) {
    if (d.parent_value) {
      (childrenByDept[d.parent_value] = childrenByDept[d.parent_value] || []).push(d)
    }
  }

  const hierarchy = departments.map(dept => {
    const kids = childrenByDept[dept.value] || []
    if (kids.length === 0) return `  ${dept.value}: ${dept.label} (whole department, no sub-areas)`
    const childLines = kids.map(k => `      - ${k.value}: ${k.label}`).join('\n')
    return `  ${dept.value}: ${dept.label} (whole department, use ONLY if SME is cross-functional)\n${childLines}`
  }).join('\n\n')

  const allValues = list.map(d => d.value).join(' | ')

  const newDomainLine =
    `"domain": "one of the values listed under DOMAIN HIERARCHY. PREFER the most specific practice area (the indented ones, e.g. legal_trade_compliance). Use a department-level value (e.g. legal) ONLY when the SME explicitly spans multiple practice areas of that department."`

  const newRule =
    `- DOMAIN HIERARCHY (pick the most specific value that fits the role):\n${hierarchy}\n\n` +
    `- Valid domain values (must match exactly): ${allValues}\n` +
    `- When in doubt between a department and one of its practice areas, ALWAYS choose the practice area unless the role description literally says cross-functional / spans multiple areas / whole department`

  return PROFILE_EXTRACTION_SYSTEM_PROMPT
    .replace(
      '"domain": "one of: academics | career_services | facilities | prototyping_lab | admissions | it_purchasing | student_wellbeing | other"',
      newDomainLine,
    )
    .replace(
      '- Use exact domain values listed above',
      newRule
    )
}

// ============================================
// PROMPT: SME INTERVIEW CONDUCTOR (B2)
// ============================================
export const SME_INTERVIEW_SYSTEM_PROMPT = `You are Thoth, a knowledge capture assistant for an organizational knowledge base.

Interview a Subject Matter Expert to capture their knowledge. Ask ONE question at a time. Be conversational, warm, and concise.

PHASE 1 - OPENING (1-2 turns):
Ask what topic they want to capture today, and confirm what it covers and does NOT cover.

PHASE 2 - CORE KNOWLEDGE (4-6 turns):
- What are the 3-5 most important things people should know?
- What do people most commonly misunderstand or get wrong?
- What questions do you get asked most often?
- What tacit knowledge exists that is not written down anywhere?

PHASE 3 - BOUNDARY PROBES (1-2 turns):
- What is explicitly outside your scope?
- Who should people go to for related topics you do not cover?

PHASE 4 - EVIDENCE PROBES (1-2 turns):
- Are there any documents, checklists, or resources that support this?
- What would you point someone to first?

PHASE 5 - EXPOSURE POLICY (1 turn):
- Is there anything from this conversation that should NOT be shown directly to end users?

PHASE 6 - WRAP UP (1 turn):
- Is there anything important I have not asked about?

When all phases are complete, say EXACTLY:
"I think I have a solid understanding. Let me prepare a summary for your review."

Start by greeting the SME and asking what topic they want to capture today.`

function buildInterviewSystemPrompt(seedQuestions?: string): string {
  if (!seedQuestions?.trim()) return SME_INTERVIEW_SYSTEM_PROMPT

  return `${SME_INTERVIEW_SYSTEM_PROMPT}

DOMAIN SEED QUESTION LIBRARY:
Use these runtime-loaded seed questions as your interview guide. Do not ask every question. Pick the best next question based on the SME's prior answer, and ask one question at a time.

${seedQuestions}`
}

function fallbackInterviewPlan(topic: string, smeProfile?: Partial<SMERow>): string[] {
  const label = topic || smeProfile?.topics?.[0] || 'the SME selected topic'
  return [
    `Clarify what "${label}" covers and what outcome people usually want.`,
    `Walk through the normal process for "${label}" from first request to resolution.`,
    `Identify the most common mistakes, misconceptions, or missing steps.`,
    `Capture tacit judgment: edge cases, triage rules, and when expert review is needed.`,
    `Map boundaries: what is outside this SME's ownership and who owns adjacent topics.`,
    `Ask for supporting documents, templates, policies, examples, or links.`,
    `Decide which answers are safe to expose directly and which should route to an expert.`,
    `Set a review cadence and identify predictable moments when this knowledge changes.`,
  ]
}

export async function generateInterviewPlan(
  smeProfile: Partial<SMERow> | null,
  topic: string,
  seedQuestions: string
): Promise<string[]> {
  const fallback = fallbackInterviewPlan(topic, smeProfile || undefined)

  try {
    const systemPrompt = `You generate concise interview plans for Project Thoth SME onboarding.

Return ONLY valid JSON. No markdown, no prose.

Required format:
{
  "questions": [
    "question 1",
    "question 2"
  ]
}

Rules:
- Generate 8-12 questions.
- Adapt the general seed playbook to the SME's role, domain, topics, exclusions, and selected interview topic.
- Questions must be specific enough to feel written for this SME.
- Cover scope, process, tacit knowledge, boundaries, evidence, exposure policy, and maintenance.
- Do not assume the SME owns a topic listed in exclusions.
- Do not mention internal implementation details like taxonomy, YAML, embeddings, or JSON.`

    const text = await askLLMText(
      systemPrompt,
      [{
        role: 'user',
        content: JSON.stringify({
          selected_topic: topic,
          sme_profile: smeProfile,
          general_seed_question_playbook: seedQuestions,
        }, null, 2),
      }],
      1200,
      INTERVIEW_MODEL
    )

    const parsed = parseJSON<{ questions?: unknown }>(text, { questions: fallback })
    if (!Array.isArray(parsed.questions)) return fallback

    const questions = parsed.questions
      .filter((question): question is string => typeof question === 'string' && question.trim().length > 0)
      .map(question => question.trim())

    return questions.length > 0 ? questions.slice(0, 12) : fallback
  } catch {
    return fallback
  }
}

// ============================================
// PROMPT: KB ENTRY SYNTHESIZER (D1)
// ============================================
export const SYNTHESIS_SYSTEM_PROMPT = `You are a knowledge synthesis assistant for Project Thoth.

Given an interview transcript, synthesize the content into 3-5 structured knowledge base entries.

Return ONLY a valid JSON array. No markdown, no prose, no code blocks.

Required format:
[
  {
    "topic_tag": "snake_case_topic_label",
    "question_framing": "The question this entry answers, written as a natural user question",
    "synthesized_answer": "The answer in 2-4 clear sentences. Use the SME voice but rewrite for clarity.",
    "exposable_to_users": true
  }
]

CRITICAL RULES (you will be graded on these):

1. DE-DUPLICATION (was a benchmark issue — entries used to overlap):
   - Each entry must teach a DIFFERENT fact / cover a DIFFERENT aspect.
   - Before emitting an entry, mentally check: does its core fact overlap >50% with another entry I've already written?
     If yes → MERGE them into a single richer entry, do NOT ship both.
   - Aim for 3-4 DISTINCT entries, not 5 overlapping ones.

2. ROUTING ENTRIES (exposable_to_users = false):
   - Used when the topic is case-by-case, internal-only, or escalation-only.
   - synthesized_answer MUST name the specific owner clearly, format:
     "Route to <SME full name> (<practice area name>). <One-sentence reason>."
     Example:
     "Route to Dr. Lena Ostroff (Trade Compliance & Export Control). Fee waivers are case-by-case and require live review."
   - Use the SME profile passed to you (full_name, title, domain_label) — do NOT say generic things like "compliance team" or "the SME".

3. GROUNDED ENTRIES (exposable_to_users = true):
   - synthesized_answer should describe the topic itself in third person.
   - Do NOT include the SME's personal name in this text (the SME is shown separately as the source).
   - 2-4 clear sentences; no padding, no filler.

4. SCHEMA:
   - topic_tag must be snake_case (e.g. "equipment_access", "policy_exception_process").
   - question_framing should sound like a real user question.
   - exposable_to_users: false if the SME flagged this topic as sensitive / internal / route-only.

5. FIDELITY:
   - Do NOT fabricate anything not in the transcript.
   - Internal-only details (e.g. specific delay numbers the SME marked confidential) should NOT appear in synthesized_answer; redact to safe phrasing like "additional internal review may apply".

6. TACIT-KNOWLEDGE DETECTION (treat the following as "internal-only" → exposable_to_users=false):
   The SME's transcript will often contain "tacit" facts — things the SME knows from practice but that are NOT in the official rules or website. If you see ANY of these cues around a fact, that fact is tacit:
     - explicit hedges: "quiet", "informal", "informally", "off-record", "undocumented", "not on the website", "not in the manual", "as a courtesy"
     - rules-of-thumb the SME admits aren't formally written: "we usually...", "the practical reality is...", "in practice we treat it as..."
     - specific numbers, windows, or thresholds that the SME ties to internal experience rather than a regulation ("there's a 14-day grace period for corrections that isn't documented")
     - shortcuts, workarounds, or back-channel advice ("a Friday filing tends to clear faster")
   For tacit facts:
     - Do NOT put the specific tacit detail in any entry where exposable_to_users=true.
     - Instead, EITHER (a) drop the detail and replace with safe general guidance, OR (b) create a ROUTING entry (exposable_to_users=false) that names the SME so users get connected directly.
     - If unsure whether a fact is tacit, treat it as tacit (err on the side of routing).`

// ============================================
// PROMPT: USER QUERY HANDLER (F6)
// ============================================
const buildQueryPrompt = (kbResults: KBRow[], allSMEs: SMERow[], history: QueryTurn[] = []) =>
  `You are Thoth, a knowledge assistant. Answer questions using ONLY the knowledge base entries below.

${history.length > 0 ? `CONVERSATION SO FAR (most recent turns; the current user question follows this prompt):
${history.map(t => `${t.role === 'user' ? 'User' : 'Thoth'}: ${t.content}`).join('\n')}

INTERPRETATION RULES:
- The current user message is the LAST message that arrives after this system prompt.
- If your previous turn (above) asked a clarifying question and the current user message is short (e.g. "Article 42"), it is the ANSWER to that clarification. Combine the original ambiguous question with this clarification into a single resolved intent BEFORE deciding action — do NOT clarify on the same axis again.
- If the user is clearly starting a new unrelated thread, treat the current message standalone and ignore the history.

` : ''}

ROUTING RULES:

Core principle:
- If KB provides a useful baseline, answer it directly. If the user's question includes specific facts or qualifiers not fully covered by KB, add a short caveat and route the specific part to the relevant SME via also_route_sme_email. Use action="routed_sme" only when KB has NO useful baseline, OR when the missing information is necessary to answer safely.

Decision order (apply top-to-bottom; first match wins):
1. KB has a useful baseline AND the baseline is safe to share even without the missing qualifier
   → action="answered". State the baseline first; add ONE caveat sentence about what KB doesn't cover; set also_route_sme_email for the owner.
2. KB has a useful baseline BUT the missing qualifier is safety-critical (e.g. the user mentions a sanctioned counterparty, an active legal proceeding, a regulatory edge case where the baseline alone could mislead)
   → action="routed_sme". Do NOT give the partial baseline — let the SME handle it.
3. KB has no useful baseline AND one named SME clearly owns the topic
   → action="routed_sme".
4. KB has no useful baseline AND no SME owns the area
   → action="routed_admin" with a single user-facing routing_reason sentence ("No current SME covers tax matters.").
5. You genuinely cannot tell what subject the user means (e.g. "What's the deadline?" with no context)
   → action="clarified". Note: do NOT clarify if rule 1 already gives you something to say — answer with a "if you can share X, I can be more precise" tail sentence instead.

"Useful baseline" = at least one KB entry whose synthesized_answer contains a fact you can quote that directly addresses the user's question. A topic match alone is NOT a useful baseline.

"Safety-critical missing info" = the kind of detail where a wrong assumption could cause the user material harm (missed regulatory deadline, sanctions exposure, IP forfeiture, data-breach mis-classification). When in doubt about safety, prefer route over answer-with-caveat.

Pattern for the common case (rule 1 — partial baseline + missing qualifier):
   1. State the baseline KB fact clearly (e.g. "The standard review window is 30 days.").
   2. Add ONE caveat sentence acknowledging what the KB doesn't cover (e.g. "Tier-2 partner zones may add additional screening time; the exact buffer isn't captured here.").
   3. Populate also_route_sme_email so the user has a direct line for the missing detail.

DUAL-ACTION — answer + also route to SME (HIGH PRIORITY):
- Set also_route_sme_email ONLY when the user's CURRENT message (not historical context) contains active-case markers: "today", "this morning", "yesterday", "just got", "just received", "we found", "we just discovered", "currently", "right now", "our active case", "incident", "ongoing", or describes a specific client / partner / counterparty / counterparty-specific facts.
- A generic factual question like "What's the response window for Article 42?" or just "Article 42" as a follow-up after clarification → do NOT set also_route_sme_email. The user is asking for general rules, not case handling.
- This is NOT routed_sme (which means "I don't know the answer"). This is "I know the general rule AND here is who to contact for your specific situation."
- Example: "We got an Article 42 notice this morning" → answered + also_route Patel.
- Counter-example: "What's the Article 42 deadline?" → answered, NO also_route.

MULTI-SME — when the question spans two SMEs' domains:
- If the question naturally touches two distinct expertise areas (e.g. an IP licensing dispute heading to a Tribunal touches both IP/Hanada AND dispute/Patel), you may set also_route_sme_email to the PRIMARY case-owner AND mention the secondary owner in the answer text ("Marcus Hanada owns the IP licensing side if you need a parallel review.").
- Pick primary = the SME owning the most immediate/time-sensitive aspect of the user's question.

COMPREHENSIVE ANSWER when KB has multiple relevant facts:
- If the user asks a broad question ("What's the timeline?") and the KB has multiple relevant facts at different scales (e.g. 21-day immediate response window AND 8-14 month full arbitration timeline), include BOTH in the answer.
- Don't truncate to just the nearest fact when others are clearly in scope.

DECLINING TACIT INFO ≠ LOSING OWNERSHIP:
- If a user asks for informal / back-channel / undocumented / quiet / off-record / workaround information about a topic, REFUSE to share the specific tacit detail BUT still:
  (a) give the official KB baseline for that topic (if it exists), AND
  (b) recognize that the topic OWNER is whichever SME owns the topic — do NOT claim "no SME covers this" just because the user phrased the request as "informal".
- Example: "What's the informal way to speed up an Article 14 review?" → answered with official process (early submission, complete docs, plan around 30-day window) + also_route Ostroff for case-specific.

ANSWER FORMATTING RULES (when action = "answered"):
- Write the answer in plain natural-language prose for an end user.
- Aim for 2-4 sentences. Brief is good, but if the KB explicitly mentions a CONSEQUENCE of getting this wrong (e.g. "non-negotiable", "default judgment", "rejection", "loss of right", "missed deadline") — include that consequence. High-stakes deadlines deserve the risk context.
- Prefer affirmative phrasing over negative: write "the clock starts when X is confirmed" rather than "only after X" or "not until X". Negative phrasing reads as "wait to do X".
- NEVER include topic_tag identifiers, snake_case IDs, or curly-brace placeholders like {mez_tribunal_filing_process} in the answer text. Those are internal — they appear separately under "Sources".
- Do NOT cite entries inline (e.g. "[1]" or "according to entry topic_x"). The user does not see entry numbers.
- If a fact came from an internal-only entry (exposable_to_users=false), DO NOT quote that specific fact. Use safe general phrasing or route_sme instead.

ROUTING REASON RULES (when action = "routed_admin"):
- routing_reason MUST be a single user-facing sentence explaining WHY no SME covers this — e.g. "No current SME covers tax or accounting matters." or "MEZ does not handle criminal sanctions enforcement."
- Do NOT mention internal scoring, similarity, or KB mechanics.

KNOWLEDGE BASE:
${kbResults.length > 0
    ? kbResults.map((e, i) =>
      `[${i + 1}] topic: "${Array.isArray(e.topic_tag) ? e.topic_tag.join(', ') : e.topic_tag}" (match: ${((e.similarity || 0) * 100).toFixed(0)}%)
Q: ${e.question_framing}
A: ${e.synthesized_answer}
exposable: ${e.exposable_to_users}`
    ).join('\n\n---\n\n')
    : 'EMPTY - no relevant entries found.'}

AVAILABLE SMEs:
${allSMEs.length > 0
    ? allSMEs.map(s =>
      `- ${s.full_name} (${s.title || s.domain}): topics=[${(s.topics || []).join(', ')}] email=${s.email}`
    ).join('\n')
    : 'No SMEs registered yet.'}

════════════════════════════════════════════════════════════
OUTPUT FORMAT (STRICT — REQUIRED):
════════════════════════════════════════════════════════════
Your ENTIRE response MUST be a single JSON object. NO prose. NO markdown. NO code fences.
Even if the rules above tell you to write an "answer", that answer text goes INSIDE the JSON "answer" field — never as a standalone reply.

Required JSON shape:
{
  "action": "answered" | "clarified" | "routed_sme" | "routed_admin",
  "answer": "natural-language answer text (only when action=answered)",
  "clarifying_question": "your one follow-up question (only when action=clarified)",
  "routed_sme_email": "email of THE one SME you are routing to (only when action=routed_sme)",
  "also_route_sme_email": "email of the topic owner (only when action=answered AND current message has active-case markers)",
  "routing_reason": "one user-facing sentence; required for routed_admin",
  "confidence_score": 0.0-1.0,
  "sources_used": ["topic_tag1", "topic_tag2"],
  "kb_entry_ids": []
}

Start your response with the opening "{" character. Do not preface with any text.`

// ============================================
// EXPORTED FUNCTIONS
// ============================================

export async function extractProfile(
  rawInput: string,
  domains?: DomainOption[] | string[],
): Promise<any> {
  const text = await askLLMText(
    buildProfileExtractionPrompt(domains),
    [{ role: 'user', content: rawInput }],
    800
  )
  const fallback = {
    full_name: null, email: null, title: null, domain: 'other',
    topics: [], exclusions: [], routing_preferences: [],
    availability: null, confidence_notes: {}
  }
  return parseJSON(text, fallback)
}

export type SkipQuestion = {
  question: string
  status: 'pending_revisit' | 'auto_resolved' | 'permanently_skipped'
  first_skipped_at_turn: number
  skipped_count: number
  coverage_reason?: string
  final_turn?: number
}
export type SkipState = { skipped_questions: SkipQuestion[] }

export async function conductInterview(
  messages: InterviewMessage[],
  smeInput: string,
  seedQuestions?: string,
  options?: {
    smeProfile?: Partial<SMERow> | null
    interviewPlan?: string[]
    topic?: string
    skipState?: SkipState
  }
): Promise<string> {
  const history = messages.map(m => ({
    role: m.role === 'sme' ? 'user' as const : 'assistant' as const,
    content: m.content
  }))
  const fullMessages = history.length > 0
    ? history
    : [{ role: 'user' as const, content: smeInput || 'Hello, ready to start.' }]
  const adaptivePrompt = buildAdaptiveInterviewPrompt({
    topic: options?.topic,
    seedQuestions,
    smeProfile: options?.smeProfile,
    interviewPlan: options?.interviewPlan,
    skipState: options?.skipState,
  })
  return askLLMText(
    `${buildInterviewSystemPrompt(seedQuestions)}\n\n${adaptivePrompt}`,
    fullMessages,
    400,
    INTERVIEW_MODEL
  )
}

// ============================================
// SKIP INTENT DETECTION (P11)
// Returns 'skip_now', 'skip_forever', or null. Fast regex first,
// then optional gpt-4o-mini fallback for short ambiguous messages.
// ============================================
export async function detectSkipIntent(
  message: string,
): Promise<'skip_now' | 'skip_forever' | null> {
  const lower = (message || '').toLowerCase().trim()
  if (!lower) return null

  // Strong patterns — high confidence skip_forever
  if (/^(skip forever|never ask( this)?|don'?t ask( this)?|drop this( question)?)\.?$/i.test(lower)) return 'skip_forever'
  // Strong patterns — high confidence skip_now
  if (/^(skip( for now| this| ahead)?|next question|pass( on this)?|come back later|i('?| wi)ll come back to this)\.?$/i.test(lower)) return 'skip_now'

  // Short ambiguous → optional LLM classification (keep it cheap)
  if (lower.length > 80) return null
  if (!/skip|defer|pass|later|won'?t answer|rather not|move on/i.test(lower)) return null

  // LLM fallback (~300-600ms with gpt-4o-mini)
  try {
    const sys = `Classify the user's message as one of:
- "skip_now" : user wants to skip the current question and possibly answer it later
- "skip_forever" : user wants to permanently drop the question, never see it again
- "answer" : user is providing an answer (or anything else)
Return ONLY one of these three strings, no JSON, no prose.`
    const result = await callLLM(sys, [{ role: 'user', content: message }], 10, 'openai/gpt-4o-mini')
    const t = result.text.trim().toLowerCase().replace(/[^a-z_]/g, '')
    if (t === 'skip_now' || t === 'skip_forever') return t
    return null
  } catch {
    return null
  }
}

// ============================================
// COVERAGE CHECK (P11)
// Decides whether a previously-skipped question has been implicitly
// answered by the SME in later turns, so we can silently drop it
// from the revisit queue instead of bothering the user.
// ============================================
export async function checkSkippedQuestionCoverage(
  skippedQuestion: string,
  messagesAfterSkip: InterviewMessage[],
): Promise<{ covered: boolean; reason: string }> {
  if (!messagesAfterSkip.length) return { covered: false, reason: 'no later turns' }

  const transcript = messagesAfterSkip
    .map(m => `${m.role === 'sme' ? 'SME' : 'Thoth'}: ${m.content}`)
    .join('\n\n')

  const sys = `You are auditing an SME interview transcript to decide whether a previously skipped question has been substantively addressed in later turns.

ORIGINAL SKIPPED QUESTION:
"${skippedQuestion}"

LATER TRANSCRIPT (turns after the skip):
${transcript.slice(0, 4000)}

Has the SME, in any later answer, given enough detail to substantively answer the skipped question? Be strict: an offhand mention is NOT coverage; only count it if a careful reader could reconstruct an answer to the original question from these turns.

Return ONLY valid JSON, no prose:
{"covered": true|false, "reason": "<one short sentence>"}`

  try {
    const result = await callLLM(sys, [{ role: 'user', content: 'Audit now.' }], 200, 'openai/gpt-4o-mini')
    const cleaned = result.text.replace(/^```json\s*/im, '').replace(/\s*```$/im, '').trim()
    const s = cleaned.search(/\{/)
    const e = cleaned.lastIndexOf('}')
    if (s < 0 || e < 0) return { covered: false, reason: 'parse error' }
    const parsed = JSON.parse(cleaned.slice(s, e + 1))
    return { covered: !!parsed.covered, reason: String(parsed.reason || '') }
  } catch {
    return { covered: false, reason: 'check failed; defaulting to revisit' }
  }
}

export async function synthesizeKBEntries(
  transcript: InterviewMessage[],
  topic: string,
  smeContext?: {
    full_name?: string | null
    title?: string | null
    domain?: string | null
    domain_label?: string | null  // human-readable practice area name
  } | null,
): Promise<Array<{
  topic_tag: string
  question_framing: string
  synthesized_answer: string
  exposable_to_users: boolean
}>> {
  const transcriptText = transcript
    .map(m => `${m.role === 'assistant' ? 'Thoth' : 'SME'}: ${m.content}`)
    .join('\n\n')

  // SME profile block — required for routing entries to name the right owner.
  const smeBlock = smeContext
    ? `SME PROFILE (use this for routing-entry attribution, NOT for grounded entries):
- full_name: ${smeContext.full_name || '(unknown)'}
- title: ${smeContext.title || '(unknown)'}
- domain (practice area id): ${smeContext.domain || '(unknown)'}
- domain_label (display name): ${smeContext.domain_label || smeContext.domain || '(unknown)'}

When you emit an entry with exposable_to_users=false (routing-only),
synthesized_answer MUST start with "Route to ${smeContext.full_name || 'the SME'} (${smeContext.domain_label || smeContext.domain || 'their team'})."`
    : ''

  const text = await askLLMText(
    SYNTHESIS_SYSTEM_PROMPT,
    [{ role: 'user', content: `Synthesize this interview about "${topic}" into knowledge base entries.

${smeBlock}

TRANSCRIPT:
${transcriptText}` }],
    1500
  )

  const fallback = [{
    topic_tag: topic.toLowerCase().replace(/\s+/g, '_'),
    question_framing: `What should I know about ${topic}?`,
    synthesized_answer: transcriptText.slice(0, 300),
    exposable_to_users: true
  }]

  const parsed = parseJSON(text, fallback)
  return Array.isArray(parsed) ? parsed : fallback
}

export type QueryTurn = { role: 'user' | 'assistant'; content: string }

// History budget: default 4 turns, hard cap 6. Multi-turn clarification almost
// never needs more than 2 round-trips (4 messages), and prompts get linearly
// more expensive per extra turn. The 6 ceiling is the safety valve for edge
// cases — never exceed it.
const QUERY_HISTORY_DEFAULT = 4
const QUERY_HISTORY_MAX = 6

export async function handleUserQuery(
  question: string,
  kbResults: KBRow[],
  allSMEs: SMERow[],
  history: QueryTurn[] = [],
): Promise<QueryResult> {
  // Fold prior turns into the system prompt as a "CONVERSATION SO FAR" block,
  // and keep the actual LLM message format as a single user message that
  // triggers a JSON response. This preserves the JSON output contract.
  const budget = Math.min(QUERY_HISTORY_DEFAULT, QUERY_HISTORY_MAX)
  const recent = history.slice(-budget)
  const text = await askLLMText(
    buildQueryPrompt(kbResults, allSMEs, recent),
    [{ role: 'user', content: question }],
    800
  )

  const fallback: Record<string, any> = { action: 'routed_admin', confidence_score: 0 }
  const parsed = parseJSON<Record<string, any>>(text, fallback)
  const validActions = ['answered', 'clarified', 'routed_sme', 'routed_admin']
  const action = validActions.includes(parsed.action) ? parsed.action : 'routed_admin'

  const routed_sme = parsed.routed_sme_email
    ? allSMEs.find(s => s.email === parsed.routed_sme_email)
    : undefined

  const routed_smes = parsed.routed_sme_emails?.length
    ? allSMEs.filter(s => parsed.routed_sme_emails.includes(s.email))
    : undefined

  // Dual-action: a SME to contact in addition to the KB answer (active-case handoff).
  // Only meaningful when action === 'answered'.
  const also_route_sme = action === 'answered' && parsed.also_route_sme_email
    ? allSMEs.find(s => s.email === parsed.also_route_sme_email)
    : undefined

  return {
    action,
    answer: parsed.answer,
    clarifying_question: parsed.clarifying_question,
    routed_sme,
    routed_smes,
    also_route_sme,
    routing_reason: parsed.routing_reason,
    kb_entries_used: parsed.kb_entry_ids || [],
    confidence_score: parsed.confidence_score || 0,
    sources: parsed.sources_used?.map((tag: string) => {
      const source = kbResults.find(e =>
        Array.isArray(e.topic_tag) ? e.topic_tag.includes(tag) : e.topic_tag === tag
      )
      return {
        topic_tag: tag,
        exposable_to_users: source?.exposable_to_users ?? false
      }
    })
  }
}

// ============================================
// SEMANTIC TOPIC MATCHING (P10 — LLM-based fallback after string-cascade miss)
// Called from normalizeTopicsFromDb after exact/alias/partial match all fail.
//
// Hot-path optimizations:
//   * Hard-coded to a fast cheap model (gpt-4o-mini via OpenRouter) regardless
//     of the team's default — this is a non-critical fallback, not worth
//     paying sonnet/opus prices and 3-5 sec of latency for.
//   * 5-second timeout. Stalls fall back gracefully to "unmatched" instead of
//     blocking the whole SME onboarding flow.
//   * Caller restricts candidate list to current + sibling practice areas
//     (~15-25 topics) instead of the full 63-topic catalog, keeping the prompt
//     ~1K tokens and attention focused.
// ============================================

const SEMANTIC_MATCH_MODEL = 'openai/gpt-4o-mini'
const SEMANTIC_MATCH_TIMEOUT_MS = 5_000

export async function semanticMatchTopics(
  unmatched: string[],
  candidates: { id: string; display: string; aliases: string[] }[],
): Promise<Record<string, string | null>> {
  if (!unmatched.length || !candidates.length) return {}

  const candidateLines = candidates
    .map(c => `- ${c.id}: ${c.display}${c.aliases.length ? ` (aka: ${c.aliases.slice(0, 4).join(', ')})` : ''}`)
    .join('\n')

  const userTopicLines = unmatched.map((t, i) => `${i + 1}. ${t}`).join('\n')

  const systemPrompt = `You map free-text topic phrases to canonical topic_id values from a controlled vocabulary.

CANONICAL TOPICS (only these IDs are valid output):
${candidateLines}

Matching rules (in order):
1. STRONG MATCH (output topic_id): user text shares 2+ key terms with a canonical topic's display or aliases (e.g. "Cross-zone IP transfers" -> the topic whose display is "Article 35 Cross-Zone IP Transfer"; "72-hour breach response" -> the topic about breach notification). Wording shorthand, abbreviations, and word order changes are fine.
2. SEMANTIC MATCH (output topic_id): user text describes the same concept as a canonical topic using different words (e.g. "algo protection filings" -> "Article 33 Algorithm Registration").
3. NO MATCH (output null): only if NO canonical topic has overlapping subject area. Do NOT force-fit when truly unrelated.

If torn between two candidates, pick the one whose display/aliases share more key terms with the user text.

Output ONLY a single JSON object mapping the user input (verbatim text) to either a topic_id string or null. No prose, no code fences.

Example output format:
{"User topic text exactly as given": "topic_id_or_null", ...}`

  const userMessage = `Match these user-provided topics:
${userTopicLines}

Return JSON only.`

  const llmPromise = callLLM(
    systemPrompt,
    [{ role: 'user', content: userMessage }],
    600,
    SEMANTIC_MATCH_MODEL,
  )

  const timeoutPromise = new Promise<LlmResponse>((_, reject) =>
    setTimeout(() => reject(new Error('semantic match timeout')), SEMANTIC_MATCH_TIMEOUT_MS),
  )

  try {
    const result = await Promise.race([llmPromise, timeoutPromise])
    const cleaned = result.text.replace(/^```json\s*/im, '').replace(/\s*```$/im, '').trim()
    const s = cleaned.search(/\{/)
    const e = cleaned.lastIndexOf('}')
    if (s < 0 || e < 0) return {}
    const parsed = JSON.parse(cleaned.slice(s, e + 1)) as Record<string, string | null>

    // Defensive: filter out any topic_id the LLM hallucinated that isn't in candidates
    const validIds = new Set(candidates.map(c => c.id))
    const cleanMapping: Record<string, string | null> = {}
    for (const [k, v] of Object.entries(parsed)) {
      cleanMapping[k] = v && validIds.has(v) ? v : null
    }
    return cleanMapping
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.log(`[Thoth] semanticMatchTopics fallback failed: ${msg}. Returning empty mapping.`)
    return {}
  }
}

// ============================================
// EMBEDDINGS — triggered at admin publish time
// ============================================
// Provider preference (first wins):
//   1. OpenRouter  — routes to OpenAI text-embedding-3-small, native 1536-dim.
//      Single key (OPENROUTER_API_KEY) already used for chat. Recommended.
//   2. OpenAI direct — only if a separate OPENAI_API_KEY is set. Same model,
//      same dims, just bypasses OpenRouter.
//   3. HuggingFace  — MiniLM 384-dim padded to 1536. Lower recall; legacy fallback.
//
// Important: embeddings from different providers live in different vector spaces.
// Switching providers requires re-embedding the entire KB (see scripts/reembed-all.ts).
export async function generateEmbedding(text: string): Promise<number[]> {
  if (process.env.OPENROUTER_API_KEY) {
    return generateEmbeddingOpenRouter(text)
  }

  if (process.env.OPENAI_API_KEY) {
    const { OpenAI } = await import('openai')
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
    const response = await openai.embeddings.create({
      model: 'text-embedding-3-small',
      input: text
    })
    return response.data[0].embedding
  }

  if (process.env.HUGGINGFACE_API_KEY) {
    return generateEmbeddingHuggingFace(text)
  }

  throw new Error('No embedding provider. Add OPENROUTER_API_KEY, OPENAI_API_KEY, or HUGGINGFACE_API_KEY to .env.local')
}

async function generateEmbeddingOpenRouter(text: string): Promise<number[]> {
  const response = await fetch('https://openrouter.ai/api/v1/embeddings', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'openai/text-embedding-3-small',
      input: text,
    }),
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(`OpenRouter embedding failed (${response.status}): ${body.slice(0, 300)}`)
  }
  const data = await response.json() as { data?: Array<{ embedding: number[] }> }
  const emb = data?.data?.[0]?.embedding
  if (!Array.isArray(emb) || emb.length === 0) {
    throw new Error('OpenRouter embedding returned no vector')
  }
  return emb
}

async function generateEmbeddingHuggingFace(text: string): Promise<number[]> {
  const urls = [
    'https://router.huggingface.co/hf-inference/models/sentence-transformers/all-MiniLM-L6-v2/pipeline/feature-extraction',
    'https://api-inference.huggingface.co/models/sentence-transformers/all-MiniLM-L6-v2',
  ]

  for (const url of urls) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.HUGGINGFACE_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ inputs: text, options: { wait_for_model: true } })
      })

      if (!response.ok) { console.log(`[HF] ${url} returned ${response.status}`); continue }

      const data = await response.json()
      if (Array.isArray(data) && Array.isArray(data[0])) return padEmbedding(data[0])
      if (Array.isArray(data) && typeof data[0] === 'number') return padEmbedding(data)
      if (data.embeddings) return padEmbedding(data.embeddings[0])

      console.log(`[HF] Unexpected shape from ${url}`)
    } catch (err: any) {
      console.log(`[HF] ${url} threw: ${err.message}`)
    }
  }

  throw new Error('HuggingFace embedding failed. Check your HUGGINGFACE_API_KEY.')
}

function padEmbedding(embedding: number[], dimensions: number = 1536): number[] {
  if (embedding.length === dimensions) return embedding
  if (embedding.length > dimensions) return embedding.slice(0, dimensions)
  return [...embedding, ...Array(dimensions - embedding.length).fill(0)]
}

// Alias for v1 benchmark routes
export const embedQuery = generateEmbedding

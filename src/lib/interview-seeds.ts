import fs from 'node:fs'
import path from 'node:path'
import yaml from 'js-yaml'

export interface SeedQuestionLibrary {
  source: string
  content: string
}

export interface AdaptiveInterviewPromptInput {
  topic?: string
  seedQuestions?: string
  smeProfile?: {
    full_name?: string
    title?: string
    domain?: string
    topics?: string[]
    exclusions?: string[]
    availability?: string
  } | null
  interviewPlan?: string[]
  skipState?: {
    skipped_questions: Array<{
      question: string
      status: 'pending_revisit' | 'auto_resolved' | 'permanently_skipped'
      first_skipped_at_turn: number
      skipped_count: number
      coverage_reason?: string
      final_turn?: number
    }>
  }
}

function readYamlAsString(filePath: string): string {
  const raw = fs.readFileSync(filePath, 'utf8')
  return yaml.dump(yaml.load(raw))
}

export function loadSeedQuestionLibrary(domain: string = 'general_sme'): SeedQuestionLibrary {
  const seedDir = path.join(process.cwd(), 'src/data/seed_questions')
  const fileName = `${domain || 'general_sme'}.yaml`
  const seedPath = path.join(seedDir, fileName)
  const fallbackPath = path.join(seedDir, 'general_sme.yaml')
  const legacyFallbackPath = path.join(seedDir, 'career_services.yaml')

  const target = fs.existsSync(seedPath)
    ? seedPath
    : fs.existsSync(fallbackPath)
      ? fallbackPath
      : legacyFallbackPath

  return {
    source: path.basename(target, '.yaml'),
    content: readYamlAsString(target),
  }
}

export function buildAdaptiveInterviewPrompt({
  topic,
  seedQuestions,
  smeProfile,
  interviewPlan = [],
  skipState,
}: AdaptiveInterviewPromptInput): string {
  const profileLines = [
    smeProfile?.full_name ? `Name: ${smeProfile.full_name}` : null,
    smeProfile?.title ? `Title / role: ${smeProfile.title}` : null,
    smeProfile?.domain ? `Domain: ${smeProfile.domain}` : null,
    smeProfile?.topics?.length ? `Owned topics: ${smeProfile.topics.join(', ')}` : null,
    smeProfile?.exclusions?.length ? `Explicit exclusions: ${smeProfile.exclusions.join(', ')}` : null,
    smeProfile?.availability ? `Availability notes: ${smeProfile.availability}` : null,
  ].filter(Boolean).join('\n')

  const topicBlock = topic
    ? `THIS INTERVIEW IS SCOPED TO TOPIC: "${topic}"
- Do NOT ask the SME to pick a topic; they already chose "${topic}".
- Stay on this topic unless the SME clearly identifies a missing or adjacent ownership area.
- Open with a concrete question adapted to "${topic}".`
    : `No single topic was selected. Start by asking which concrete responsibility or recurring question the SME wants to capture first.`

  const planBlock = interviewPlan.length
    ? interviewPlan.map((question, index) => `${index + 1}. ${question}`).join('\n')
    : 'No generated plan is available yet. Use the generic seed library and SME profile to choose the best next question.'

  const seedBlock = seedQuestions?.trim()
    ? seedQuestions
    : 'No seed library was loaded. Use the standard SME interview phases.'

  // ── P11: skip queue awareness ──
  // The backend already handles skip command DETECTION before this prompt
  // is built (regex + LLM fallback). What the LLM here needs to know is:
  // (1) which questions are pending revisit (don't re-ask too early, but DO
  //     revisit before wrap-up), and (2) which are permanently skipped (never
  //     re-ask, ever).
  const pending = (skipState?.skipped_questions ?? []).filter(s => s.status === 'pending_revisit')
  const permanent = (skipState?.skipped_questions ?? []).filter(s => s.status === 'permanently_skipped')

  const skipBlock = (pending.length || permanent.length)
    ? `\nSKIP QUEUE STATE:
${pending.length ? `Pending revisit (revisit ONE before wrap-up; do NOT re-ask immediately):\n${pending.map(s => `  - "${s.question}"`).join('\n')}` : 'No pending revisits.'}
${permanent.length ? `Permanently dropped (NEVER ask again):\n${permanent.map(s => `  - "${s.question}"`).join('\n')}` : ''}
`
    : ''

  // ── P11 + P2 Issue 3: memory check + Phase clarity ──
  const meta = `INTERVIEW QUALITY RULES:

1. MEMORY CHECK — before asking ANY question, scan the conversation history
   and ask: "Has the SME already substantively addressed this content?"
   If yes → pick a different aspect they have NOT covered.
   Never re-ask for content the SME already provided.

2. PHASE CLARITY — each question should target ONE distinct aspect.
   Do NOT mix these in a single question:
     a) Scope / identity ("what's your role with X")
     b) User intent ("what users want when they come about X")
     c) Process steps ("walk me through the workflow")
     d) Common blockers ("what people get wrong / get stuck on")
     e) Tacit knowledge ("undocumented patterns")
     f) Boundaries ("what's adjacent but NOT yours")
     g) Evidence ("templates / documents")
     h) Exposure policy ("what should not be shared with end users")

3. PHASE 1 (opening) must be SCOPE only — do NOT ask about process here.
   Process belongs in its own dedicated question (item c above) and only ONCE.

4. WRAP-UP GATE — before saying "I think I have a solid understanding...":
   • All aspects (a)-(h) must have been covered or attempted
   • Skip queue's pending_revisit list must be empty (revisit them first)
   • Never wrap up while the SME has been only 1-2 turns deep
`

  return `ADAPTIVE SME INTERVIEW INSTRUCTIONS

Adapt every question to the SME's role, domain, selected topics, exclusions, uploaded materials, and prior answers.
Do not ask seed questions verbatim when a more specific version would be clearer.
Ask exactly ONE question at a time.
Prefer concrete wording over generic wording.
If ownership is uncertain, ask a clarifying boundary question before assuming the SME owns the topic.

SME PROFILE CONTEXT:
${profileLines || 'No profile context available.'}

${topicBlock}

GENERATED INTERVIEW PLAN:
Use this plan as a guide, not a rigid script. Skip questions already answered and generate natural follow-ups when the SME reveals useful tacit knowledge.
${planBlock}

GENERAL SEED QUESTION PLAYBOOK:
${seedBlock}
${skipBlock}
${meta}`
}

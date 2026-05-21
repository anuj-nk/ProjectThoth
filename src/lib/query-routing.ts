type SmeCandidate = {
  full_name?: string
  email?: string
  domain?: string
  topics?: unknown
}

type RouteTarget = {
  type: 'sme' | 'admin'
  sme_name: string | null
  sme_email: string | null
  specialization: string
  reason: string
}

type DeterministicRoute = {
  decision: 'routing'
  routed_to: RouteTarget[]
}

const GENERIC_CLARIFICATION_PATTERNS = [
  /^can you help me\??$/i,
  /^help\??$/i,
  /^i need help\.?$/i,
  /^what'?s the process\??$/i,
  /^tell me more\.?$/i,
]

const ADMIN_KEYWORDS = [
  'coffee', 'cafeteria', 'lunch', 'housing', 'apartment', 'parking', 'vacation',
  'pto', 'payroll', 'mental', 'health', 'counseling', 'building', 'badge',
]

const STOP_WORDS = new Set([
  'a', 'about', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'can',
  'do', 'does', 'for', 'from', 'get', 'had', 'handle', 'handles', 'have',
  'how', 'i', 'if', 'in', 'is', 'it', 'me', 'my', 'need', 'of', 'on', 'or',
  'our', 'should', 'that', 'the', 'this', 'to', 'we', 'what', 'when', 'where',
  'who', 'why', 'with', 'you', 'your',
])

function tokenize(text: string): Set<string> {
  return new Set(text
    .toLowerCase()
    .replace(/[_/-]/g, ' ')
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(token => token.length > 2 && !STOP_WORDS.has(token)))
}

function normalizeTopics(topics: unknown): string[] {
  if (!Array.isArray(topics)) return []
  return topics
    .map(topic => String(topic || '').trim())
    .filter(Boolean)
}

function overlapCount(left: Set<string>, right: Set<string>): number {
  let count = 0
  left.forEach(token => {
    if (right.has(token)) count++
  })
  return count
}

function isGenericQuestion(question: string): boolean {
  const trimmed = question.trim()
  return GENERIC_CLARIFICATION_PATTERNS.some(pattern => pattern.test(trimmed))
}

function routeToAdmin(reason: string): DeterministicRoute {
  return {
    decision: 'routing',
    routed_to: [{
      type: 'admin',
      sme_name: null,
      sme_email: null,
      specialization: 'General',
      reason,
    }],
  }
}

export function resolveDeterministicRoute(
  question: string,
  smes: SmeCandidate[]
): DeterministicRoute | null {
  if (isGenericQuestion(question)) return null

  const questionTokens = tokenize(question)
  if (questionTokens.size < 2) return null

  const scored = smes
    .map(sme => {
      const topics = normalizeTopics(sme.topics)
      const topicTokens = tokenize(topics.join(' '))
      const domainTokens = tokenize(String(sme.domain || ''))
      const topicOverlap = overlapCount(questionTokens, topicTokens)
      const domainOverlap = overlapCount(questionTokens, domainTokens)
      const score = topicOverlap * 2 + domainOverlap

      return {
        sme,
        topics,
        topicOverlap,
        domainOverlap,
        score,
      }
    })
    .filter(match => match.score >= 2)
    .sort((a, b) => b.score - a.score)

  if (scored.length) {
    const selected = scored.slice(0, 3)
    return {
      decision: 'routing',
      routed_to: selected.map(match => ({
        type: 'sme',
        sme_name: match.sme.full_name || null,
        sme_email: match.sme.email || null,
        specialization: match.topics.slice(0, 3).join(', ') || match.sme.domain || 'General',
        reason: match.topicOverlap > 0
          ? 'The question overlaps this SME topic area.'
          : 'The question overlaps this SME specialization.',
      })),
    }
  }

  const hasAdminSignal = Array.from(questionTokens).some(token => ADMIN_KEYWORDS.includes(token))
  if (hasAdminSignal || questionTokens.size >= 3) {
    return routeToAdmin('No listed SME owns this topic.')
  }

  return null
}

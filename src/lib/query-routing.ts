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
  'procurement', 'facilities', 'package', 'mailroom', 'catering', 'equipment',
  'expense',
]

const OUT_OF_SCOPE_PATTERNS = [
  /\bmental\s+health\b/i,
  /\bbenefits?\b/i,
  /\bcafeteria\b/i,
  /\bcoffee\s+shop\b/i,
  /\blaptop\s+password\b/i,
  /\binvoice\s+payment\b/i,
  /\bprocurement\b/i,
  /\bdata\s+center\s+(rack|server|hardware)\b/i,
  /\bpersonal\s+(package|parcel|delivery|mail)\b/i,
  /\boffice\s+(supply|supplies|equipment)\b/i,
  /\bcompany\s+(address|location)\s+for\s+(personal|a\s+package)\b/i,
]

const LEGAL_SCOPE_HINTS = [
  /\b(subpoena|lawsuit|litigation|claim|settlement)\b/i,
  /\b(contract|msa|sow|liability|indemnity)\b/i,
  /\b(privacy|personal\s+data|breach|gdpr|ccpa|dpia)\b/i,
  /\b(patent|trademark|copyright|trade\s+secret)\b/i,
  /\b(export|sanction|regulatory|compliance\s+filing)\b/i,
  /\b(termination|harassment|noncompete|accommodation)\b/i,
]

const STOP_WORDS = new Set([
  'a', 'about', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'can',
  'do', 'does', 'for', 'from', 'get', 'had', 'handle', 'handles', 'have',
  'how', 'i', 'if', 'in', 'is', 'it', 'me', 'my', 'need', 'of', 'on', 'or',
  'our', 'should', 'that', 'the', 'this', 'to', 'we', 'what', 'when', 'where',
  'who', 'why', 'with', 'you', 'your', 'before', 'review', 'filing', 'process',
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

function shouldAddPrivacyCompanion(question: string): boolean {
  return /\b(personal\s+data|data\s+breach|breach|security\s+obligation|security\s+obligations|privacy)\b/i.test(question)
}

function isCommercialContractsMatch(route: RouteTarget): boolean {
  return /\b(vendor|msa|contract|liability|indemnity)\b/i.test(route.specialization)
}

function pickPrivacySme(smes: SmeCandidate[]): SmeCandidate | null {
  const hit = smes.find(sme => {
    const domain = String(sme.domain || '').toLowerCase()
    const topics = normalizeTopics(sme.topics).join(' ').toLowerCase()
    return domain.includes('privacy') || topics.includes('privacy') || topics.includes('personal data')
  })
  return hit || null
}

function hasOutOfScopeSignal(question: string): boolean {
  return OUT_OF_SCOPE_PATTERNS.some(pattern => pattern.test(question))
}

function hasLegalScopeHint(question: string): boolean {
  return LEGAL_SCOPE_HINTS.some(pattern => pattern.test(question))
}

export function resolveDeterministicRoute(
  question: string,
  smes: SmeCandidate[]
): DeterministicRoute | null {
  if (isGenericQuestion(question)) return null
  if (hasOutOfScopeSignal(question) && !hasLegalScopeHint(question)) {
    return routeToAdmin('This question is outside listed legal SME topics.')
  }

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
    const bestScore = scored[0].score
    const selected = scored
      .filter(match => match.score >= Math.max(2, bestScore - 1))
      .slice(0, 3)

    let routedTo = selected.map(match => ({
      type: 'sme' as const,
      sme_name: match.sme.full_name || null,
      sme_email: match.sme.email || null,
      specialization: match.topics.slice(0, 3).join(', ') || match.sme.domain || 'General',
      reason: match.topicOverlap > 0
        ? 'The question overlaps this SME topic area.'
        : 'The question overlaps this SME specialization.',
    }))

    // Commercial-contracts + security/data questions should include Privacy SME.
    if (
      shouldAddPrivacyCompanion(question) &&
      routedTo.some(isCommercialContractsMatch) &&
      !routedTo.some(route => /\bprivacy\b/i.test(route.specialization))
    ) {
      const privacy = pickPrivacySme(smes)
      if (privacy) {
        routedTo = [
          ...routedTo,
          {
            type: 'sme',
            sme_name: privacy.full_name || null,
            sme_email: privacy.email || null,
            specialization: 'privacy',
            reason: 'Privacy SME joins when security or personal-data obligations are involved.',
          },
        ]
      }
    }

    return {
      decision: 'routing',
      routed_to: routedTo.slice(0, 3),
    }
  }

  const hasAdminSignal = Array.from(questionTokens).some(token => ADMIN_KEYWORDS.includes(token))
  if (hasAdminSignal) {
    return routeToAdmin('No listed SME owns this topic.')
  }

  return null
}

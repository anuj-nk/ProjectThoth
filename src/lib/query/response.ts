import type { RouteTarget } from './types'

const CITATION_RE = /\[KB-\d+(?:,\s*\d+)*\]/

export function ensureKbCitation(answer: string, sourceCount: number): string {
  const trimmed = answer.trim()
  if (!trimmed || sourceCount <= 0 || CITATION_RE.test(trimmed)) return trimmed
  return `${trimmed} [KB-1]`
}

function priorTopicFromContext(question: string, contextualizedQuestion: string): string | null {
  const prior = contextualizedQuestion.replace(question, '').trim()
  const techinMatch = prior.match(/\bTECHIN\s*601\b/i)
  if (techinMatch && /\b(fee|cost|credit)\b/i.test(prior)) return 'standard TECHIN 601 fee'
  if (techinMatch) return 'TECHIN 601'

  const cptMatch = prior.match(/\bCPT\b/i)
  if (cptMatch) return 'CPT'

  const optMatch = prior.match(/\bOPT\b/i)
  if (optMatch) return 'OPT'

  return null
}

export function buildRoutingAnswer(input: {
  targets: RouteTarget[]
  question: string
  contextualizedQuestion: string
}): string {
  const priorTopic = priorTopicFromContext(input.question, input.contextualizedQuestion)
  const contextPrefix = priorTopic ? `Since you were asking about the ${priorTopic}, ` : ''
  const adminOnly = input.targets.length === 1 && input.targets[0].type === 'admin'
  const supportNeed = /\b(overwhelmed|mental health|counseling|crisis|support)\b/i.test(input.question)

  if (adminOnly) {
    if (supportNeed) {
      return "I'm sorry you're dealing with that. This needs support from a person rather than a generic knowledge-base answer, so I've logged it for the admin team."
    }

    return `${contextPrefix}this needs a human review rather than a generic knowledge-base answer. I've logged it for the admin team.`
  }

  if (input.targets.length === 1) {
    return `${contextPrefix}I don't have a complete answer in the knowledge base. I'm connecting you with ${input.targets[0].sme_name}, who owns this area.`
  }

  return `${contextPrefix}this spans multiple areas. I recommend consulting: ${input.targets.map(target => target.sme_name || 'Admin').join(', ')}.`
}

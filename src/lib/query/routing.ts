import { resolveDeterministicRoute } from '@/lib/query-routing'
import type { QueryDecision, RouteTarget, SmeCandidate } from './types'

function adminTarget(reason: string): RouteTarget {
  return {
    type: 'admin',
    sme_name: null,
    sme_email: null,
    specialization: 'General',
    reason,
  }
}

export function decideRoute(question: string, allSMEs: SmeCandidate[]): QueryDecision {
  const routed = resolveDeterministicRoute(question, allSMEs)
  const targets = routed?.routed_to?.length
    ? routed.routed_to
    : [adminTarget('No listed SME owns this topic.')]

  const hasSmeTarget = targets.some(target => target.type === 'sme')
  return {
    type: hasSmeTarget ? 'sme_route' : 'admin_route',
    contextualizedQuestion: question,
    targets,
    reason: hasSmeTarget
      ? 'Question maps to one or more registered SME topic areas.'
      : targets[0]?.reason || 'No matching knowledge base entry or SME topic.',
  }
}

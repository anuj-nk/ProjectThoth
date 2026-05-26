import { contextualizeQuestion } from './context'
import { queryMatchesRouteTrigger } from '@/lib/kb-metadata'
import { isGeneralAnswerQuestion } from './general'
import { asksForOwner, buildClarifyingQuestion, needsClarification, requiresHumanReview } from './intent'
import { rankAnswerCandidates } from './retrieval'
import { decideRoute } from './routing'
import type { QueryDecision, QueryDecisionInput } from './types'

function adminRoute(contextualizedQuestion: string, reason: string): QueryDecision {
  return {
    type: 'admin_route',
    contextualizedQuestion,
    targets: [{
      type: 'admin',
      sme_name: null,
      sme_email: null,
      specialization: 'General',
      reason,
    }],
    reason,
  }
}

export function decideQuery(input: QueryDecisionInput): QueryDecision {
  const contextualizedQuestion = contextualizeQuestion(input.question, input.recentTurns)

  if (needsClarification(input.question)) {
    return {
      type: 'clarification',
      contextualizedQuestion,
      clarifyingQuestion: buildClarifyingQuestion(input.question),
      reason: 'Question is too broad to answer or route reliably.',
    }
  }

  if (requiresHumanReview(input.question)) {
    return adminRoute(
      contextualizedQuestion,
      'The question involves individualized support or financial circumstances that require human review.'
    )
  }

  if (asksForOwner(input.question)) {
    const route = decideRoute(contextualizedQuestion, input.allSMEs)
    return {
      ...route,
      contextualizedQuestion,
      reason: 'Question asks who owns or handles the topic, so route to the responsible person instead of answering from KB content.',
    }
  }

  if (isGeneralAnswerQuestion(input.question)) {
    return {
      type: 'general_answer',
      contextualizedQuestion,
      reason: 'Question asks for general help and does not require approved internal knowledge.',
    }
  }

  const ranked = rankAnswerCandidates(
    input.kbResults,
    contextualizedQuestion,
    input.recentTurns,
    input.confidenceThreshold
  )

  const policyRouteCandidate = ranked.results.find(entry =>
    entry.answer_policy?.answer_mode === 'route'
    || queryMatchesRouteTrigger(contextualizedQuestion, entry.retrieval_metadata)
  )
  if (policyRouteCandidate) {
    const route = decideRoute(contextualizedQuestion, input.allSMEs)
    return {
      ...route,
      contextualizedQuestion,
      reason: policyRouteCandidate.answer_policy?.route_reason
        || 'Knowledge policy metadata says this question should route to a human.',
    }
  }

  if (ranked.answerable && ranked.results.some(entry => entry.exposable_to_users !== false)) {
    return {
      type: 'answer',
      contextualizedQuestion,
      confidence: ranked.topHybridScore,
      entries: ranked.results.filter(entry => entry.exposable_to_users !== false),
      reason: 'Approved knowledge base entries passed the confidence threshold.',
    }
  }

  const route = decideRoute(contextualizedQuestion, input.allSMEs)
  return {
    ...route,
    contextualizedQuestion,
  }
}

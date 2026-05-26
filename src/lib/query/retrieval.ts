import { rankHybridKbResults } from '@/lib/query-retrieval'
import type { KbCandidate, QueryTurn } from './types'

export function rankAnswerCandidates(
  kbResults: KbCandidate[],
  question: string,
  recentTurns: QueryTurn[],
  confidenceThreshold: number
) {
  return rankHybridKbResults(kbResults, question, recentTurns, confidenceThreshold)
}

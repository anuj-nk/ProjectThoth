import type { QueryTurn } from './types'

const FOLLOW_UP_PATTERN = /\b(that|this|it|those|they|them|going back|what about|does that|if we|settle before|switching topics|waiver|hardship)\b/i
const TOPIC_SWITCH_PATTERN = /^\s*switching topics\b/i
const GOING_BACK_PATTERN = /\bgoing back to\s+([^,?.]+)/i

export function contextualizeQuestion(question: string, recentTurns: QueryTurn[]): string {
  const trimmed = question.trim()
  if (TOPIC_SWITCH_PATTERN.test(trimmed)) return trimmed

  const goingBack = trimmed.match(GOING_BACK_PATTERN)
  if (goingBack) {
    const target = goingBack[1].toLowerCase().trim()
    const priorMatch = [...recentTurns]
      .reverse()
      .find(turn => String(turn.question || '').toLowerCase().includes(target))

    if (priorMatch?.question) return `${priorMatch.question.trim()} ${trimmed}`
  }

  if (!FOLLOW_UP_PATTERN.test(trimmed)) return trimmed

  const prior = [...recentTurns]
    .reverse()
    .find(turn => typeof turn.question === 'string' && turn.question.trim().length > 10)

  if (!prior?.question) return trimmed
  return `${prior.question.trim()} ${trimmed}`
}

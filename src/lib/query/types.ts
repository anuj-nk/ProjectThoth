export type QueryTurn = {
  question?: string
  answer?: string
  response_type?: string
}

export type KbCandidate = {
  entry_id?: string
  sme_id?: string
  topic_tag?: string | string[]
  question_framing?: string
  synthesized_answer?: string
  exposable_to_users?: boolean
  similarity?: number
  hybrid_score?: number
  lexical_score?: number
  topic_score?: number
  retrieval_metadata?: {
    question_variants?: string[]
    keywords?: string[]
    entities?: string[]
    route_triggers?: string[]
  } | null
  answer_policy?: {
    answer_mode?: 'answer' | 'route' | 'clarify'
    sensitivity?: 'low' | 'medium' | 'high'
    route_reason?: string
  } | null
  [key: string]: any
}

export type SmeCandidate = {
  full_name?: string
  email?: string
  domain?: string
  topics?: unknown
}

export type RouteTarget = {
  type: 'sme' | 'admin'
  sme_name: string | null
  sme_email: string | null
  specialization: string
  reason: string
}

export type QueryDecision =
  | {
      type: 'clarification'
      contextualizedQuestion: string
      clarifyingQuestion: string
      reason: string
    }
  | {
      type: 'answer'
      contextualizedQuestion: string
      confidence: number
      entries: KbCandidate[]
      reason: string
    }
  | {
      type: 'general_answer'
      contextualizedQuestion: string
      reason: string
    }
  | {
      type: 'sme_route'
      contextualizedQuestion: string
      targets: RouteTarget[]
      reason: string
    }
  | {
      type: 'admin_route'
      contextualizedQuestion: string
      targets: RouteTarget[]
      reason: string
    }

export type QueryDecisionInput = {
  question: string
  recentTurns: QueryTurn[]
  kbResults: KbCandidate[]
  allSMEs: SmeCandidate[]
  confidenceThreshold: number
}

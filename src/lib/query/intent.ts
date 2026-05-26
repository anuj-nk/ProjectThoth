const GENERIC_CLARIFICATION_PATTERNS = [
  /^can you help me\??$/i,
  /^help\??$/i,
  /^i need help\.?$/i,
  /^what'?s the process\??$/i,
  /^tell me more\.?$/i,
  /^i have a (question|privacy question|compliance matter)\.?$/i,
  /^i have a question about my internship\.?$/i,
  /^i have a question about (an|the)?\s*internship\.?$/i,
  /^i have a question about article \d+\.?$/i,
]

export function needsClarification(question: string): boolean {
  const trimmed = question.trim()
  return GENERIC_CLARIFICATION_PATTERNS.some(pattern => pattern.test(trimmed))
}

export function requiresHumanReview(question: string): boolean {
  return /\b(financial hardship|financial aid|scholarship|hardship|emergency funds?|fee waiver because)\b/i.test(question)
}

export function asksForOwner(question: string): boolean {
  return /\b(who handles|who owns|who can review|who should (i|we) (talk|speak) to|who do (i|we) (talk|speak) to)\b/i.test(question)
}

export function buildClarifyingQuestion(question: string): string {
  const articleMatch = question.match(/\bArticle\s+\d+\b/i)
  if (articleMatch) {
    return `Which ${articleMatch[0]} topic or process are you asking about?`
  }

  if (/\bprivacy\b/i.test(question)) {
    return 'Which privacy topic are you asking about?'
  }

  if (/\binternship\b/i.test(question)) {
    return 'Which part of the internship process are you asking about, such as paperwork, CPT, TECHIN 601, or offer details?'
  }

  if (/\bcompliance\b/i.test(question)) {
    return 'Which compliance matter are you asking about?'
  }

  return 'What topic do you need help with?'
}

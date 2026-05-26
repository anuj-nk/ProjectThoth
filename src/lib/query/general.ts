const GENERAL_HELP_PATTERNS = [
  /\bhow should i (write|phrase|ask|prepare|organize|summarize|explain)\b/i,
  /\bcan you (explain|summarize|help me write|help me phrase)\b/i,
  /\bwhat are good (questions|follow[- ]?up questions|ways|steps)\b/i,
  /\bwhat does .+ mean in simple terms\b/i,
]

const INTERNAL_OR_SENSITIVE_PATTERNS = [
  /\b(article|policy|procedure|deadline|window|classification|registration|tribunal|mediation|arbitration)\s+\d*/i,
  /\b(our|company|t-mobile|internal|specific case|client|payment data|breach|visa|sevis|legal|compliance)\b/i,
  /\bwho (handles|owns|reviews|certifies|notifies)\b/i,
  /\bcan i (skip|file|submit|request|appeal)\b/i,
]

export function isGeneralAnswerQuestion(question: string): boolean {
  const trimmed = question.trim()
  if (INTERNAL_OR_SENSITIVE_PATTERNS.some(pattern => pattern.test(trimmed))) return false
  return GENERAL_HELP_PATTERNS.some(pattern => pattern.test(trimmed))
}

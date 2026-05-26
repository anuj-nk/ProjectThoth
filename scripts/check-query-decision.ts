import assert from 'node:assert/strict'
import { decideQuery } from '../src/lib/query/decision-engine'
import { buildRoutingAnswer, ensureKbCitation } from '../src/lib/query/response'

const sme = {
  full_name: 'Maya Chen',
  email: 'maya@example.com',
  domain: 'privacy',
  topics: ['Article 39 breach notification', 'payment data breach', 'privacy impact assessment'],
}

const kbEntry = {
  entry_id: 'entry-1',
  topic_tag: ['article_39_breach_notification'],
  question_framing: 'What is the Article 39 breach notification window?',
  synthesized_answer: 'Article 39 requires breach notification within 72 hours after discovery.',
  exposable_to_users: true,
  similarity: 0.83,
  retrieval_metadata: {
    question_variants: ['What is the Article 39 breach notification window?'],
    keywords: ['article 39', 'breach notification'],
    entities: ['Article 39'],
    route_triggers: ['payment data', 'specific case'],
  },
  answer_policy: {
    answer_mode: 'answer',
    sensitivity: 'medium',
  } as const,
}

const vague = decideQuery({
  question: 'Can you help me?',
  recentTurns: [],
  kbResults: [kbEntry],
  allSMEs: [sme],
  confidenceThreshold: 0.75,
})
assert.equal(vague.type, 'clarification')

const broadInternship = decideQuery({
  question: 'I have a question about my internship.',
  recentTurns: [],
  kbResults: [kbEntry],
  allSMEs: [sme],
  confidenceThreshold: 0.75,
})
assert.equal(broadInternship.type, 'clarification')

const general = decideQuery({
  question: 'How should I write a polite email asking for an update?',
  recentTurns: [],
  kbResults: [],
  allSMEs: [sme],
  confidenceThreshold: 0.75,
})
assert.equal(general.type, 'general_answer')

const internalPolicy = decideQuery({
  question: "What's our company's vacation policy?",
  recentTurns: [],
  kbResults: [],
  allSMEs: [sme],
  confidenceThreshold: 0.75,
})
assert.equal(internalPolicy.type, 'admin_route')

const answer = decideQuery({
  question: 'What is the Article 39 breach notification window?',
  recentTurns: [],
  kbResults: [kbEntry],
  allSMEs: [sme],
  confidenceThreshold: 0.75,
})
assert.equal(answer.type, 'answer')
assert.equal(answer.entries[0].entry_id, 'entry-1')

const route = decideQuery({
  question: 'We had a payment data breach, who can review the case?',
  recentTurns: [],
  kbResults: [],
  allSMEs: [sme],
  confidenceThreshold: 0.75,
})
assert.equal(route.type, 'sme_route')
assert.equal(route.targets[0].sme_email, 'maya@example.com')

const ownerRouteBeatsAnswer = decideQuery({
  question: 'Who handles Article 39 breach notification?',
  recentTurns: [],
  kbResults: [kbEntry],
  allSMEs: [sme],
  confidenceThreshold: 0.75,
})
assert.equal(ownerRouteBeatsAnswer.type, 'sme_route')

const policyRoute = decideQuery({
  question: 'The breach involves payment data. Who can review my specific case?',
  recentTurns: [],
  kbResults: [kbEntry],
  allSMEs: [sme],
  confidenceThreshold: 0.75,
})
assert.equal(policyRoute.type, 'sme_route')

const financialHardshipRoute = decideQuery({
  question: "Can someone help me get a waiver because I'm in financial hardship?",
  recentTurns: [{ question: "What's the standard TECHIN 601 fee?", answer: 'TECHIN 601 costs $59 per credit.' }],
  kbResults: [{
    ...kbEntry,
    topic_tag: ['techin_601'],
    question_framing: 'What is the standard TECHIN 601 fee?',
    synthesized_answer: 'TECHIN 601 costs $59 per credit. General waiver availability is not covered in the approved checklist.',
    similarity: 0.88,
  }],
  allSMEs: [{
    full_name: 'Career Services',
    email: 'career@example.com',
    domain: 'career_services',
    topics: ['TECHIN 601', 'CPT', 'internship paperwork'],
  }],
  confidenceThreshold: 0.75,
})
assert.equal(financialHardshipRoute.type, 'admin_route')
assert.match(financialHardshipRoute.contextualizedQuestion, /TECHIN 601/i)

const followUp = decideQuery({
  question: 'Does that change for payment data?',
  recentTurns: [{ question: 'What is the Article 39 breach notification window?', answer: 'Article 39 requires notice within 72 hours.' }],
  kbResults: [kbEntry],
  allSMEs: [sme],
  confidenceThreshold: 0.75,
})
assert.ok(followUp.contextualizedQuestion.includes('Article 39 breach notification window'))

const topicSwitch = decideQuery({
  question: 'Switching topics - how do I file an Article 33 algorithm registration?',
  recentTurns: [{ question: 'How long does MEZ Tribunal arbitration take?', answer: 'Most cases take 45 to 60 days.' }],
  kbResults: [],
  allSMEs: [sme],
  confidenceThreshold: 0.75,
})
assert.equal(topicSwitch.contextualizedQuestion, 'Switching topics - how do I file an Article 33 algorithm registration?')

const goingBack = decideQuery({
  question: 'Going back to arbitration, what was the typical timeline?',
  recentTurns: [
    { question: 'How long does MEZ Tribunal arbitration take?', answer: 'Most cases take 45 to 60 days.' },
    { question: 'How do I file an Article 33 algorithm registration?', answer: 'File the registration packet with the IP review team.' },
  ],
  kbResults: [],
  allSMEs: [sme],
  confidenceThreshold: 0.75,
})
assert.ok(goingBack.contextualizedQuestion.startsWith('How long does MEZ Tribunal arbitration take?'))

const routingAnswer = buildRoutingAnswer({
  targets: [{
    type: 'admin',
    sme_name: null,
    sme_email: null,
    specialization: 'General',
    reason: 'No listed SME owns this topic.',
  }],
  question: "Can someone help me get a waiver because I'm in financial hardship?",
  contextualizedQuestion: "What's the standard TECHIN 601 fee? Can someone help me get a waiver because I'm in financial hardship?",
})
assert.match(routingAnswer, /TECHIN 601/i)
assert.match(routingAnswer, /standard TECHIN 601 fee/i)
assert.match(routingAnswer, /admin team/i)

const mentalHealthRoutingAnswer = buildRoutingAnswer({
  targets: [{
    type: 'admin',
    sme_name: null,
    sme_email: null,
    specialization: 'General',
    reason: 'No listed SME owns this topic.',
  }],
  question: "I'm feeling overwhelmed and need mental health support. Who do I talk to?",
  contextualizedQuestion: "I'm feeling overwhelmed and need mental health support. Who do I talk to?",
})
assert.match(mentalHealthRoutingAnswer, /sorry/i)
assert.match(mentalHealthRoutingAnswer, /support/i)

assert.equal(
  ensureKbCitation('TECHIN 601 costs $59 per credit.', 1),
  'TECHIN 601 costs $59 per credit. [KB-1]'
)
assert.equal(
  ensureKbCitation('TECHIN 601 costs $59 per credit. [KB-1]', 1),
  'TECHIN 601 costs $59 per credit. [KB-1]'
)

console.log('query decision checks passed')

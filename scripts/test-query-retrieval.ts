import assert from 'node:assert/strict'
import {
  rankHybridKbResults,
  shouldFallbackToApprovedKb,
} from '../src/lib/query-retrieval'

const approvedEntry = {
  entry_id: 'entry-1',
  topic_tag: ['customer_data_consent'],
  question_framing: 'When do we need customer data consent?',
  synthesized_answer: 'Customer consent is required before using personal data for a new purpose.',
  exposable_to_users: true,
  similarity: 0.42,
}

const unrelatedEntry = {
  entry_id: 'entry-2',
  topic_tag: ['vacation_policy'],
  question_framing: 'What is the company vacation policy?',
  synthesized_answer: 'Vacation requests are handled by HR.',
  exposable_to_users: true,
  similarity: 0.48,
}

{
  const ranked = rankHybridKbResults(
    [unrelatedEntry, approvedEntry],
    'When do we need customer data consent?',
    [],
    0.75
  )

  assert.equal(ranked.answerable, true)
  assert.equal(ranked.results[0].entry_id, 'entry-1')
  assert.ok(
    ranked.topHybridScore >= 0.75,
    `expected hybrid score to clear answer threshold, got ${ranked.topHybridScore}`
  )
}

{
  const ranked = rankHybridKbResults(
    [approvedEntry],
    'Does that change for a new purpose?',
    [{ question: 'When do we need customer data consent?', answer: approvedEntry.synthesized_answer }],
    0.75
  )

  assert.equal(ranked.answerable, true)
  assert.equal(ranked.results[0].entry_id, 'entry-1')
}

{
  assert.equal(shouldFallbackToApprovedKb([], false), true)
  assert.equal(shouldFallbackToApprovedKb([approvedEntry], true), false)
}

console.log('query retrieval checks passed')

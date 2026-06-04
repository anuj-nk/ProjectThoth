import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildGroundedFastAnswer } from '../src/lib/query-answer'

const answer = buildGroundedFastAnswer([
  {
    synthesized_answer: 'Vendor MSAs need Legal review when limitation of liability is uncapped.',
    structured_content: {
      key_points: [
        'Review is required when confidentiality or data breach claims are excluded.',
        'Review is required if the liability cap is below twelve months of fees.',
      ],
    },
  },
], 'Approved knowledge disclaimer.')

assert.ok(answer, 'fast answer should be produced for an approved KB entry')
assert.match(answer!, /uncapped\. \[KB-1\]/)
assert.match(answer!, /data breach claims are excluded\. \[KB-1\]/)
assert.match(answer!, /twelve months of fees\. \[KB-1\]/)
assert.match(answer!, /Approved knowledge disclaimer\.$/)

const empty = buildGroundedFastAnswer([], 'Disclaimer.')
assert.equal(empty, null, 'fast answer should not fabricate without a KB entry')

const route = fs.readFileSync(path.join(process.cwd(), 'src/app/api/v1/query/route.ts'), 'utf8')
assert.ok(
  route.includes('buildGroundedFastAnswer') && route.includes('grounded-fast-answer'),
  'v1 query route should use the deterministic fast answer for single-turn grounded KB answers'
)

console.log('query answer contract checks passed')

import assert from 'node:assert/strict'
import { resolveDeterministicRoute } from '../src/lib/query-routing'

const smes = [
  {
    full_name: 'Pat Career',
    email: 'pat@example.com',
    domain: 'career_services',
    topics: ['internship', 'offer_negotiation', 'cpt'],
  },
  {
    full_name: 'Priya Privacy',
    email: 'priya@example.com',
    domain: 'compliance',
    topics: ['privacy_impact_assessment', 'cross_zone_transfer'],
  },
  {
    full_name: 'Marco IP',
    email: 'marco@example.com',
    domain: 'legal',
    topics: ['algorithm_registration', 'patent_eligibility'],
  },
]

{
  const routed = resolveDeterministicRoute('Who handles internship offer negotiation?', smes)
  assert.equal(routed?.decision, 'routing')
  assert.equal(routed?.routed_to.length, 1)
  assert.equal(routed?.routed_to[0].type, 'sme')
  assert.equal(routed?.routed_to[0].sme_name, 'Pat Career')
}

{
  const routed = resolveDeterministicRoute(
    'Does cross-zone transfer affect algorithm registration?',
    smes
  )
  assert.equal(routed?.decision, 'routing')
  assert.deepEqual(
    routed?.routed_to.map(route => route.sme_name).sort(),
    ['Marco IP', 'Priya Privacy']
  )
}

{
  const routed = resolveDeterministicRoute('Where is the closest coffee shop?', smes)
  assert.equal(routed?.decision, 'routing')
  assert.equal(routed?.routed_to.length, 1)
  assert.equal(routed?.routed_to[0].type, 'admin')
}

{
  const routed = resolveDeterministicRoute('Can you help me?', smes)
  assert.equal(routed, null)
}

console.log('query routing checks passed')

import { supabaseAdmin } from '@/lib/supabase'
import type { DomainEntry, TopicEntry } from '@/lib/taxonomy-types'

function canonicalize(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, ' ')
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
}

function normalizeText(raw: string): string {
  return raw.toLowerCase().trim()
}

function normalizeTopicRow(row: any): TopicEntry {
  return {
    id: row.id,
    display: row.display,
    domain: row.domain,
    aliases: Array.isArray(row.aliases) ? row.aliases : [],
    parent_id: row.parent_id ?? null,
    owner_sme_id: row.owner_sme_id ?? null,
    exposable: row.exposable ?? true,
    routing_note: row.routing_note ?? null,
  }
}

export async function getDomainValues(): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from('sme_domains')
    .select('value')
    .eq('active', true)
    .order('value')

  if (error) throw error
  return (data ?? []).map(row => row.value)
}

export async function getActiveDomainsFromDb(category?: string): Promise<DomainEntry[]> {
  let query = supabaseAdmin
    .from('sme_domains')
    .select('value, label, category, parent_value, active')
    .eq('active', true)
    .order('parent_value', { nullsFirst: true })   // Departments (parent=null) first
    .order('label')

  if (category) query = query.eq('category', category)

  const { data, error } = await query
  if (error) throw error
  return (data ?? []) as DomainEntry[]
}

export async function getTopicsByDomainFromDb(
  domain?: string,
  includeNonExposable = true
): Promise<TopicEntry[]> {
  // sme_topics.domain points at practice areas (Layer 2), never at departments
  // (Layer 1). When caller passes a DEPARTMENT value (parent_value=null), we
  // need to expand it to every practice area under it; otherwise topic-lookup
  // returns 0 rows for cross-functional SMEs who selected "Whole department".
  let topicDomains: string[] | undefined
  if (domain) {
    const { data: domainRow, error: domainErr } = await supabaseAdmin
      .from('sme_domains')
      .select('value, parent_value')
      .eq('value', domain)
      .maybeSingle()
    if (domainErr) throw domainErr

    if (domainRow && domainRow.parent_value === null) {
      // It's a department -> expand to every active practice area under it
      const { data: children, error: childErr } = await supabaseAdmin
        .from('sme_domains')
        .select('value')
        .eq('parent_value', domain)
        .eq('active', true)
      if (childErr) throw childErr
      topicDomains = (children ?? []).map(c => c.value)
      if (topicDomains.length === 0) return []
    } else {
      // It's a practice area (or unknown) -> direct lookup
      topicDomains = [domain]
    }
  }

  let query = supabaseAdmin
    .from('sme_topics')
    .select('id, display, domain, aliases, parent_id, owner_sme_id, exposable, routing_note')
    .order('domain')
    .order('display')

  if (topicDomains) query = query.in('domain', topicDomains)
  if (!includeNonExposable) query = query.eq('exposable', true)

  const { data, error } = await query
  if (error) throw error
  return (data ?? []).map(normalizeTopicRow)
}

// Returns topics from SIBLING practice areas (same department, different
// practice area). Used to populate the "topics NOT my responsibility"
// boundary screen — the SME should mark things that are adjacent but
// owned by another team, not items from their own practice area.
//
// Behavior:
//   * If `domain` is a practice area (has a parent_value):
//     returns topics from every sibling practice area under that parent.
//   * If `domain` is a department (parent_value is null):
//     returns topics from sibling departments' practice areas (rare case;
//     useful for a generalist who manages a whole department).
//   * If `domain` is missing or unknown: returns [].
export async function getSiblingTopicsFromDb(
  domain: string | undefined,
  includeNonExposable = true,
): Promise<TopicEntry[]> {
  if (!domain) return []

  const { data: currentRow, error: currentErr } = await supabaseAdmin
    .from('sme_domains')
    .select('value, parent_value')
    .eq('value', domain)
    .maybeSingle()
  if (currentErr) throw currentErr
  if (!currentRow) return []

  let siblingValues: string[]
  if (currentRow.parent_value) {
    // Current is a practice area -> siblings are other practice areas under
    // the same department.
    const { data: siblings, error: sibErr } = await supabaseAdmin
      .from('sme_domains')
      .select('value')
      .eq('active', true)
      .eq('parent_value', currentRow.parent_value)
      .neq('value', domain)
    if (sibErr) throw sibErr
    siblingValues = (siblings ?? []).map(s => s.value)
  } else {
    // Current is a department itself ("Whole department" SME) -> siblings are
    // every practice area under EVERY OTHER department. Same intent: "topics
    // adjacent to my scope that I want explicit boundary on".
    const { data: otherDepts, error: deptErr } = await supabaseAdmin
      .from('sme_domains')
      .select('value')
      .eq('active', true)
      .is('parent_value', null)
      .neq('value', domain)
    if (deptErr) throw deptErr
    const otherDeptValues = (otherDepts ?? []).map(d => d.value)
    if (otherDeptValues.length === 0) {
      siblingValues = []
    } else {
      const { data: practiceAreas, error: paErr } = await supabaseAdmin
        .from('sme_domains')
        .select('value')
        .eq('active', true)
        .in('parent_value', otherDeptValues)
      if (paErr) throw paErr
      siblingValues = (practiceAreas ?? []).map(p => p.value)
    }
  }

  if (siblingValues.length === 0) return []

  let topicsQuery = supabaseAdmin
    .from('sme_topics')
    .select('id, display, domain, aliases, parent_id, owner_sme_id, exposable, routing_note')
    .in('domain', siblingValues)
    .order('domain')
    .order('display')

  if (!includeNonExposable) topicsQuery = topicsQuery.eq('exposable', true)

  const { data: topics, error: topicsErr } = await topicsQuery
  if (topicsErr) throw topicsErr
  return (topics ?? []).map(normalizeTopicRow)
}

export async function normalizeDomainFromDb(raw: unknown): Promise<string | null> {
  if (!raw || typeof raw !== 'string') return null

  const lower = normalizeText(raw)
  if (!lower) return null

  const snake = canonicalize(raw)
  const compact = lower.replace(/[^\w]+/g, ' ').trim()
  const candidates = Array.from(new Set([lower, snake, compact].filter(Boolean)))

  const { data: exact, error: exactError } = await supabaseAdmin
    .from('sme_domains')
    .select('value')
    .in('value', candidates)
    .eq('active', true)
    .limit(1)
    .maybeSingle()

  if (exactError) throw exactError
  if (exact?.value) return exact.value

  const { data: alias, error: aliasError } = await supabaseAdmin
    .from('sme_domain_aliases')
    .select('domain_value')
    .in('alias', candidates)
    .limit(1)
    .maybeSingle()

  if (aliasError) throw aliasError
  return alias?.domain_value ?? null
}

function matchTopic(raw: string, topics: TopicEntry[]): string | null {
  const q = normalizeText(raw)
  const snake = canonicalize(raw)

  for (const topic of topics) {
    if (topic.id === q || topic.id === snake) return topic.id
    if (normalizeText(topic.display) === q || canonicalize(topic.display) === snake) return topic.id
    if (topic.aliases.some(alias => normalizeText(alias) === q || canonicalize(alias) === snake)) {
      return topic.id
    }
  }

  for (const topic of topics) {
    if (normalizeText(topic.display).includes(q) || q.includes(topic.id) || snake.includes(topic.id)) {
      return topic.id
    }
    if (topic.aliases.some(alias => {
      const aliasText = normalizeText(alias)
      const aliasSnake = canonicalize(alias)
      return aliasText.includes(q) || q.includes(aliasText) || snake.includes(aliasSnake)
    })) {
      return topic.id
    }
  }

  return null
}

export async function normalizeTopicFromDb(raw: string, domain?: string): Promise<string | null> {
  const topics = await getTopicsByDomainFromDb(domain, true)
  return matchTopic(raw, topics)
}

export async function normalizeTopicsFromDb(
  raws: string[],
  domain?: string
): Promise<{ matched: string[]; unmatched: string[] }> {
  const topics = await getTopicsByDomainFromDb(domain, true)
  const matched: string[] = []
  const stillUnmatched: string[] = []

  // Step 1: existing fast string cascade (exact id / display / alias / partial)
  for (const raw of raws) {
    const id = matchTopic(raw, topics)
    if (id && !matched.includes(id)) matched.push(id)
    else if (!id) stillUnmatched.push(raw)
  }

  // Step 2: LLM semantic match fallback for anything the cascade missed.
  // We restrict the candidate pool to current + sibling practice areas
  // (under the same department) instead of the full 63-topic catalog, so
  // the prompt stays small and the model stays focused.
  if (stillUnmatched.length > 0 && domain) {
    try {
      const { semanticMatchTopics } = await import('./claude')
      const siblings = await getSiblingTopicsFromDb(domain, true)
      const candidates = [...topics, ...siblings].map(t => ({
        id: t.id,
        display: t.display,
        aliases: t.aliases,
      }))

      const mapping = await semanticMatchTopics(stillUnmatched, candidates)

      const trulyUnmatched: string[] = []
      for (const raw of stillUnmatched) {
        const llmId = mapping[raw]
        if (llmId && !matched.includes(llmId)) {
          matched.push(llmId)
        } else if (!llmId) {
          trulyUnmatched.push(raw)
        }
      }

      return { matched, unmatched: trulyUnmatched }
    } catch (err) {
      // If LLM step fails for any reason, fall back to the pre-LLM state
      console.log(`[Thoth] semantic match step failed; using string-cascade result only: ${err instanceof Error ? err.message : String(err)}`)
      return { matched, unmatched: stillUnmatched }
    }
  }

  return { matched, unmatched: stillUnmatched }
}

import { generateEmbedding } from '../src/lib/claude'
import { buildKnowledgeMetadata } from '../src/lib/kb-metadata'
import { supabaseAdmin } from '../src/lib/supabase'

type EvalEntry = {
  topic_tag: string[]
  question_framing: string
  synthesized_answer: string
  exposable_to_users: boolean
}

const ENTRIES: EvalEntry[] = [
  {
    topic_tag: ['techin_601', 'cpt', 'internship_fee'],
    question_framing: 'How much does TECHIN 601 cost per credit?',
    synthesized_answer: 'TECHIN 601 costs $59 per credit for the CPT internship registration. Students should register for TECHIN 601 before submitting CPT paperwork.',
    exposable_to_users: true,
  },
  {
    topic_tag: ['internship_paperwork', 'cpt', 'techin_601'],
    question_framing: 'What paperwork do I need before I start my internship?',
    synthesized_answer: 'Before the internship starts, students should review the offer letter, register for TECHIN 601, submit the CPT application at least 90 days before the start date, attach the signed offer letter, updated I-20, and CPT form, and bring a printed CPT approval letter on official letterhead for day one.',
    exposable_to_users: true,
  },
  {
    topic_tag: ['techin_601', 'fee_waiver'],
    question_framing: 'Can I get a waiver for TECHIN 601?',
    synthesized_answer: 'The approved career-services knowledge base only confirms the standard TECHIN 601 CPT fee of $59 per credit. It does not include a general waiver policy, so students should ask the program team or admin office for waiver-specific options.',
    exposable_to_users: true,
  },
  {
    topic_tag: ['opt', 'iss', 'career_services_boundary'],
    question_framing: 'Is OPT timing different from CPT timing?',
    synthesized_answer: 'OPT timing is different from CPT and is not covered by the approved career-services CPT checklist. Students should consult International Student Services for official OPT timing and eligibility guidance.',
    exposable_to_users: true,
  },
]

async function metadataColumnsAvailable(): Promise<boolean> {
  const { error } = await supabaseAdmin
    .from('knowledge_entries')
    .select('retrieval_metadata, answer_policy')
    .limit(1)

  return !error
}

async function getCareerServicesSmeId(): Promise<string> {
  const { data, error } = await supabaseAdmin
    .from('sme_profiles')
    .select('sme_id')
    .eq('email', 'probe-career-services@gix.uw.edu')
    .maybeSingle()

  if (error) throw error
  if (data?.sme_id) return data.sme_id

  const fallback = await supabaseAdmin
    .from('sme_profiles')
    .select('sme_id')
    .eq('domain', 'career_services')
    .limit(1)
    .maybeSingle()

  if (fallback.error) throw fallback.error
  if (!fallback.data?.sme_id) throw new Error('No career_services SME found for eval KB seeding')

  return fallback.data.sme_id
}

async function findExisting(question: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from('knowledge_entries')
    .select('entry_id')
    .eq('question_framing', question)
    .limit(1)
    .maybeSingle()

  if (error) throw error
  return data?.entry_id ?? null
}

async function main() {
  const smeId = await getCareerServicesSmeId()
  const includeMetadata = await metadataColumnsAvailable()

  for (const entry of ENTRIES) {
    const embedding = await generateEmbedding(`${entry.question_framing}\n\n${entry.synthesized_answer}`)
    const metadata = buildKnowledgeMetadata({
      topicTags: entry.topic_tag,
      question: entry.question_framing,
      answer: entry.synthesized_answer,
      exposableToUsers: entry.exposable_to_users,
    })

    const payload = {
      sme_id: smeId,
      topic_tag: entry.topic_tag,
      question_framing: entry.question_framing,
      synthesized_answer: entry.synthesized_answer,
      exposable_to_users: entry.exposable_to_users,
      status: 'approved',
      embedding,
      approved_by_sme_id: smeId,
      approved_at: new Date().toISOString(),
      next_review_due: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(),
      ...(includeMetadata ? metadata : {}),
    }

    const existingId = await findExisting(entry.question_framing)
    if (existingId) {
      const { error } = await supabaseAdmin
        .from('knowledge_entries')
        .update(payload)
        .eq('entry_id', existingId)
      if (error) throw error
      console.log(`updated ${entry.question_framing}`)
    } else {
      const { error } = await supabaseAdmin
        .from('knowledge_entries')
        .insert(payload)
      if (error) throw error
      console.log(`inserted ${entry.question_framing}`)
    }
  }
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})

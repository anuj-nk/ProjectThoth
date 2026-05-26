import { createClient } from '@supabase/supabase-js'
import { buildKnowledgeMetadata } from '../src/lib/kb-metadata'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!supabaseUrl || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

const supabase = createClient(supabaseUrl, serviceKey)

type KbRow = {
  entry_id: string
  topic_tag: string[] | string | null
  question_framing: string
  synthesized_answer: string
  exposable_to_users: boolean
  retrieval_metadata?: Record<string, any> | null
  answer_policy?: Record<string, any> | null
}

function topicTags(row: KbRow): string[] {
  if (Array.isArray(row.topic_tag)) return row.topic_tag
  if (typeof row.topic_tag === 'string') return [row.topic_tag]
  return []
}

async function main() {
  const { data, error } = await supabase
    .from('knowledge_entries')
    .select('entry_id, topic_tag, question_framing, synthesized_answer, exposable_to_users, retrieval_metadata, answer_policy')

  if (error) throw error

  let updated = 0
  for (const row of (data || []) as KbRow[]) {
    const metadata = buildKnowledgeMetadata({
      topicTags: topicTags(row),
      question: row.question_framing,
      answer: row.synthesized_answer,
      exposableToUsers: row.exposable_to_users,
      rawMetadata: row.retrieval_metadata || undefined,
      rawPolicy: row.answer_policy || undefined,
    })

    const { error: updateError } = await supabase
      .from('knowledge_entries')
      .update(metadata)
      .eq('entry_id', row.entry_id)

    if (updateError) throw updateError
    updated++
  }

  console.log(`Backfilled metadata for ${updated} knowledge_entries rows.`)
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})

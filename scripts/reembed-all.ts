/**
 * scripts/reembed-all.ts
 *
 * Re-embed every approved KB entry with the currently-configured embedding
 * provider. Required when switching providers (HF MiniLM ↔ OpenAI 3-small):
 * vectors from different models live in different spaces and can't be mixed
 * with vectors from another model in the same `match_kb_entries` index.
 *
 * Usage:
 *   tsx scripts/reembed-all.ts            # all approved entries
 *   tsx scripts/reembed-all.ts <sme_id>   # only entries for one SME
 */

import { generateEmbedding } from '../src/lib/claude'
import { kbApi, supabaseAdmin } from '../src/lib/supabase'

async function main() {
  const smeId = process.argv[2]
  let query = supabaseAdmin
    .from('knowledge_entries')
    .select('entry_id, sme_id, topic_tag, question_framing, synthesized_answer')
    .eq('status', 'approved')
  if (smeId) query = query.eq('sme_id', smeId)
  const { data: entries, error } = await query
  if (error) throw error
  console.log(`Re-embedding ${entries?.length ?? 0} approved entries...`)

  let ok = 0
  let fail = 0
  for (const e of (entries || [])) {
    try {
      const text = `${e.question_framing}\n\n${e.synthesized_answer}`
      const emb = await generateEmbedding(text)
      await kbApi.storeEmbedding(e.entry_id, emb)
      ok++
      const tagPreview = Array.isArray(e.topic_tag) ? e.topic_tag[0] : e.topic_tag
      console.log(`  ✓ ${tagPreview} (${emb.length} dims)`)
    } catch (err: any) {
      fail++
      console.error(`  ✗ ${e.entry_id} failed: ${err.message || err}`)
    }
  }
  console.log(`\nDone. ${ok} OK · ${fail} failed.`)
}

main().catch(err => { console.error('FATAL:', err); process.exit(1) })

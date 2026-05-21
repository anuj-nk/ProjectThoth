import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const migrationPath = path.join(process.cwd(), 'supabase/migrations/001_initial_schema.sql')
const sql = fs.readFileSync(migrationPath, 'utf8')
const lowerSql = sql.toLowerCase()
const allMigrations = fs
  .readdirSync(path.join(process.cwd(), 'supabase/migrations'))
  .filter(file => file.endsWith('.sql'))
  .sort()
  .map(file => fs.readFileSync(path.join(process.cwd(), 'supabase/migrations', file), 'utf8'))
  .join('\n')
const lowerAllMigrations = allMigrations.toLowerCase()

function indexOfRequired(fragment: string): number {
  const index = lowerSql.indexOf(fragment.toLowerCase())
  assert.notEqual(index, -1, `Missing required SQL fragment: ${fragment}`)
  return index
}

assert.equal(
  /not meant to be run|context only|user-defined/i.test(sql),
  false,
  '001_initial_schema.sql must be an executable migration, not a schema dump'
)

const uuidExtension = indexOfRequired('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"')
const pgcryptoExtension = indexOfRequired('CREATE EXTENSION IF NOT EXISTS pgcrypto')
const vectorExtension = indexOfRequired('CREATE EXTENSION IF NOT EXISTS vector')
const smeProfiles = indexOfRequired('CREATE TABLE IF NOT EXISTS public.sme_profiles')
const interviewSessions = indexOfRequired('CREATE TABLE IF NOT EXISTS public.interview_sessions')
const rawTranscripts = indexOfRequired('CREATE TABLE IF NOT EXISTS public.raw_transcripts')
const knowledgeEntries = indexOfRequired('CREATE TABLE IF NOT EXISTS public.knowledge_entries')

assert.ok(uuidExtension < smeProfiles, 'uuid-ossp extension must be created before uuid_generate_v4() defaults')
assert.ok(pgcryptoExtension < smeProfiles, 'pgcrypto extension must be created before later gen_random_uuid() defaults')
assert.ok(vectorExtension < knowledgeEntries, 'vector extension must be created before vector(1536) columns')
assert.ok(smeProfiles < interviewSessions, 'sme_profiles must be created before interview_sessions FK references it')
assert.ok(interviewSessions < rawTranscripts, 'interview_sessions must be created before raw_transcripts FK references it')
assert.ok(rawTranscripts < knowledgeEntries, 'raw_transcripts must be created before knowledge_entries FK references it')

indexOfRequired('embedding vector(1536)')
indexOfRequired('topic_tag text[]')
indexOfRequired('supporting_doc_ids jsonb')
indexOfRequired('uploaded_doc_ids jsonb')
indexOfRequired('synthesized_entry_ids jsonb')

assert.equal(
  /user-defined/i.test(allMigrations),
  false,
  'Migrations must not contain schema-dump placeholder types'
)
assert.ok(
  lowerAllMigrations.includes('create or replace function public.match_kb_entries'),
  'Migrations must create match_kb_entries for benchmark query retrieval'
)

console.log('migration sanity checks passed')

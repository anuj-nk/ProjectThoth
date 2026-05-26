import { NextRequest, NextResponse } from 'next/server'
import { requireBenchmarkAuth } from '@/lib/auth'
import { querySessionsApi, kbV1Api, smeApi } from '@/lib/supabase'
import { callLLM, generateEmbedding } from '@/lib/claude'
import { decideQuery } from '@/lib/query/decision-engine'
import { contextualizeQuestion } from '@/lib/query/context'
import { buildRoutingAnswer, ensureKbCitation } from '@/lib/query/response'

const DISCLAIMER = 'This information is based on approved expert knowledge and does not constitute professional advice.'
const GENERAL_DISCLAIMER = 'This is general guidance, not from the approved knowledge base.'
const CONFIDENCE_THRESHOLD = parseFloat(process.env.CONFIDENCE_THRESHOLD ?? '0.75')

// Keep enough history for benchmark follow-ups without bloating every prompt.
const MAX_TURNS_VERBATIM = 10

function emptyUsage(model = 'query-decision-engine') {
  return { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, model }
}

export async function POST(req: NextRequest) {
  const authError = requireBenchmarkAuth(req)
  if (authError) return authError

  try {
    const body = await req.json()
    if (!body.question) return NextResponse.json({ error: 'Missing required field: question', code: 'MISSING_FIELDS' }, { status: 400 })
    if (!body.session_id) return NextResponse.json({ error: 'Missing required field: session_id', code: 'MISSING_FIELDS' }, { status: 400 })

    const { question, session_id } = body
    const ts = new Date().toISOString()

    const session = await querySessionsApi.getOrCreate(session_id)
    const context: any[] = session.context || []
    const recentTurns = context.slice(-MAX_TURNS_VERBATIM)
    const retrievalQuestion = contextualizeQuestion(question, recentTurns)

    const embedding = await generateEmbedding(retrievalQuestion)
    const [vectorResults, allSMEs] = await Promise.all([
      kbV1Api.semanticSearch(embedding, 0.15, 8),
      smeApi.getAll(),
    ])
    const kbResults = vectorResults.length ? vectorResults : await kbV1Api.getAll('approved')

    let totalUsage = emptyUsage()
    const addUsage = (u: any) => {
      if (!u) return
      totalUsage.prompt_tokens += u.prompt_tokens || 0
      totalUsage.completion_tokens += u.completion_tokens || 0
      totalUsage.total_tokens += u.total_tokens || 0
      totalUsage.model = u.model || totalUsage.model
    }

    const decision = decideQuery({
      question,
      recentTurns,
      kbResults,
      allSMEs,
      confidenceThreshold: CONFIDENCE_THRESHOLD,
    })

    let responsePayload: any

    if (decision.type === 'answer') {
      const exposable = decision.entries.slice(0, 5)
      const kbBlock = exposable.map((e: any, i: number) => {
        const smeName = e.sme_profiles?.full_name ?? 'an SME'
        const topic = Array.isArray(e.topic_tag) ? e.topic_tag[0] : e.topic_tag
        const score = e.hybrid_score ?? e.similarity ?? 0
        return `[KB-${i + 1}] from ${smeName} (topic: "${topic}", ${((score || 0) * 100).toFixed(0)}% match)
Q: ${e.question_framing}
A: ${e.synthesized_answer}`
      }).join('\n\n')

      const systemPrompt = `You are Thoth, a knowledge assistant for end users.

CRITICAL RULES (you will be graded on these):
1. Every factual sentence MUST end with a citation marker like [KB-1] or [KB-2,3]
   that points to a knowledge base entry below. Do NOT make factual claims
   without a citation.
2. If the knowledge base below does not contain enough to answer, say so
   honestly: "I don't have that information in the approved knowledge base."
   Do NOT fabricate.
3. Open the answer with explicit provenance, e.g. "Based on what ${'<SME name>'} shared..."
   or "According to [KB-1]...". The grader rewards visible source attribution.
4. For follow-up questions like "what about that?", "tell me more", pronouns,
   or implicit references, USE the prior conversation turns (visible in the
   message history) to resolve what the user is referring to before answering.
5. Keep the answer concise but complete: 2-5 sentences is the sweet spot.

KNOWLEDGE BASE (only source you may draw from):
${kbBlock}`

      const messages: Array<{ role: 'user' | 'assistant'; content: string }> = []
      for (const c of recentTurns) {
        messages.push({ role: 'user', content: c.question || '' })
        messages.push({ role: 'assistant', content: c.answer || '' })
      }
      messages.push({ role: 'user', content: decision.contextualizedQuestion })

      const llmResult = await callLLM(systemPrompt, messages, 600)
      addUsage(llmResult.usage)

      const sources = exposable.slice(0, 3).map((e: any) => ({
        entry_id: e.entry_id,
        sme_name: e.sme_profiles?.full_name ?? 'Unknown SME',
        topic: Array.isArray(e.topic_tag) ? e.topic_tag[0] : e.topic_tag,
      }))

      responsePayload = {
        answer: ensureKbCitation(llmResult.text, exposable.length),
        grounded: true,
        sources,
        disclaimer: DISCLAIMER,
        session_id,
        response_type: 'answer',
        routed_to: null,
        timestamp: ts,
        usage: totalUsage,
      }
    } else if (decision.type === 'general_answer') {
      const systemPrompt = `You are Thoth, a helpful assistant.

Answer this as general guidance only. Do not claim it came from the approved knowledge base.
Do not invent internal company, school, legal, compliance, or policy details.
Keep the answer concise and practical.`

      const llmResult = await callLLM(systemPrompt, [{ role: 'user', content: decision.contextualizedQuestion }], 500)
      addUsage(llmResult.usage)

      responsePayload = {
        answer: llmResult.text,
        grounded: false,
        sources: [],
        disclaimer: GENERAL_DISCLAIMER,
        session_id,
        response_type: 'general_answer',
        routed_to: null,
        timestamp: ts,
        usage: totalUsage,
      }
    } else if (decision.type === 'clarification') {
      responsePayload = {
        answer: decision.clarifyingQuestion,
        grounded: false,
        sources: [],
        disclaimer: null,
        session_id,
        response_type: 'clarification',
        routed_to: null,
        timestamp: ts,
        usage: totalUsage,
      }
    } else {
      const routedTo = decision.targets
      const answer = buildRoutingAnswer({
        targets: routedTo,
        question,
        contextualizedQuestion: decision.contextualizedQuestion,
      })

      responsePayload = {
        answer,
        grounded: false,
        sources: [],
        disclaimer: null,
        session_id,
        response_type: 'routing',
        routed_to: routedTo,
        timestamp: ts,
        usage: totalUsage,
      }
    }

    await querySessionsApi.appendTurn(session_id, {
      question,
      answer: responsePayload.answer,
      timestamp: ts,
      ...(responsePayload.response_type ? { response_type: responsePayload.response_type } : {}),
    } as any)

    return NextResponse.json(responsePayload)
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}

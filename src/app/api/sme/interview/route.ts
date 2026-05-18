// ============================================
// API: /api/sme/interview
// Conduct and save SME knowledge interviews
// ============================================

import { NextRequest, NextResponse } from 'next/server'
import {
  conductInterview,
  generateInterviewPlan,
  synthesizeKBEntries,
  detectSkipIntent,
  checkSkippedQuestionCoverage,
  type SkipState,
  type SkipQuestion,
} from '@/lib/claude'
import { loadSeedQuestionLibrary } from '@/lib/interview-seeds'
import { interviewApi, kbApi, transcriptApi, smeApi } from '@/lib/supabase'
import type { InterviewMessage } from '@/types'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { action, sme_id, topic, interview_id, message, uploaded_doc_ids } = body

    // --- Start a new interview ---
    if (action === 'start') {
      if (!sme_id || !topic) {
        return NextResponse.json(
          { error: 'sme_id and topic required' },
          { status: 400 }
        )
      }

      const session = await interviewApi.create(sme_id)
      const sme = await smeApi.getById(sme_id)
      const seedLibrary = loadSeedQuestionLibrary(sme?.domain || 'general_sme')
      const interviewPlan = await generateInterviewPlan(sme, topic, seedLibrary.content)

      // Get first question from Claude
      const firstMessage = await conductInterview(
        [],
        `We are capturing knowledge about "${topic}".`,
        seedLibrary.content,
        { smeProfile: sme, interviewPlan, topic }
      )

      const messages: InterviewMessage[] = [{
        role: 'assistant',
        content: firstMessage,
        timestamp: new Date().toISOString()
      }]

      // Store topic in draft_profile; move to active stage
      await interviewApi.update(session.session_id, {
        draft_profile: {
          topic,
          seed_questions: seedLibrary.content,
          seed_source: seedLibrary.source,
          generated_interview_plan: interviewPlan
        },
        stage: 'interview_active',
        message_history: messages
      })

      return NextResponse.json({
        interview_id: session.session_id,
        message: firstMessage,
        status: 'in_progress'
      })
    }

    // --- Save & Exit (P11): pause interview, keep state, redirect ---
    if (action === 'save_exit') {
      if (!interview_id) {
        return NextResponse.json({ error: 'interview_id required' }, { status: 400 })
      }
      const session = await interviewApi.getById(interview_id)
      if (!session) return NextResponse.json({ error: 'Interview not found' }, { status: 404 })

      await interviewApi.update(interview_id, { stage: 'paused' })
      return NextResponse.json({
        status: 'paused',
        interview_id,
        message: 'Your interview has been saved. You can resume anytime from your dashboard.',
      })
    }

    // --- Continue interview (with P11 skip handling) ---
    if (action === 'message' || action === 'skip_now' || action === 'skip_forever') {
      if (!interview_id) {
        return NextResponse.json({ error: 'interview_id required' }, { status: 400 })
      }
      // 'message' requires a message body; explicit skip actions don't.
      if (action === 'message' && !message) {
        return NextResponse.json({ error: 'message required' }, { status: 400 })
      }

      const session = await interviewApi.getById(interview_id)
      if (!session) {
        return NextResponse.json({ error: 'Interview not found' }, { status: 404 })
      }

      // Determine effective skip intent
      // 1. explicit button action → use directly
      // 2. action='message' with skip-y text → detect via regex + LLM fallback
      let skipIntent: 'skip_now' | 'skip_forever' | null = null
      if (action === 'skip_now') skipIntent = 'skip_now'
      else if (action === 'skip_forever') skipIntent = 'skip_forever'
      else if (message) skipIntent = await detectSkipIntent(message)

      const sme = await smeApi.getById(session.sme_id)
      const draftProfile = session.draft_profile as any
      const seedQuestions = draftProfile?.seed_questions || loadSeedQuestionLibrary(sme?.domain || 'general_sme').content
      const prevMessages: InterviewMessage[] = session.message_history || []
      const skipState: SkipState = draftProfile?.skip_state || { skipped_questions: [] }
      const turnNumber = prevMessages.filter(m => m.role === 'sme').length + 1

      // If skip, find the Thoth question being skipped (= last assistant message)
      const lastAssistantMsg = [...prevMessages].reverse().find(m => m.role === 'assistant')
      const skippedQuestionText = lastAssistantMsg?.content || ''

      let updatedSkipState = skipState

      // ── A. SKIP path ──────────────────────────────────────────────
      if (skipIntent && skippedQuestionText) {
        const existing = skipState.skipped_questions.find(s => s.question === skippedQuestionText)
        const targetStatus: SkipQuestion['status'] =
          skipIntent === 'skip_forever' ? 'permanently_skipped' : 'pending_revisit'

        if (existing) {
          existing.skipped_count += 1
          existing.status = skipIntent === 'skip_forever' ? 'permanently_skipped' : existing.status
        } else {
          skipState.skipped_questions.push({
            question: skippedQuestionText,
            status: targetStatus,
            first_skipped_at_turn: turnNumber,
            skipped_count: 1,
          })
        }
        updatedSkipState = skipState
      }

      // Build SME-side message (record the skip / actual message)
      const smeContent = skipIntent
        ? `[${skipIntent.toUpperCase()}]${message ? ' ' + message : ''}`
        : message!
      const messagesWithSme: InterviewMessage[] = [
        ...prevMessages,
        { role: 'sme', content: smeContent, timestamp: new Date().toISOString() },
      ]

      // ── B. Pre-wrap-up REVISIT trigger ────────────────────────────
      // Heuristic: after ~6 SME turns, attempt to revisit any pending_revisit
      // questions one at a time (coverage-check first to silently auto-resolve).
      let revisitPrompt: string | null = null
      if (turnNumber >= 6 && updatedSkipState.skipped_questions.some(s => s.status === 'pending_revisit')) {
        const next = updatedSkipState.skipped_questions.find(s => s.status === 'pending_revisit')!
        const skipIndex = messagesWithSme.findIndex(m => m.role === 'assistant' && m.content === next.question)
        const msgsAfter = skipIndex >= 0 ? messagesWithSme.slice(skipIndex + 1) : messagesWithSme
        const cov = await checkSkippedQuestionCoverage(next.question, msgsAfter)
        if (cov.covered) {
          next.status = 'auto_resolved'
          next.coverage_reason = cov.reason
          next.final_turn = turnNumber
        } else {
          revisitPrompt = `Earlier you skipped: "${next.question}". Want to take a shot at it now? If not, just type "skip forever" and I'll move on.`
        }
      }

      // ── C. Generate next assistant message ────────────────────────
      let assistantResponse: string
      if (revisitPrompt) {
        assistantResponse = revisitPrompt
      } else {
        assistantResponse = await conductInterview(
          messagesWithSme,
          '',
          seedQuestions,
          {
            smeProfile: sme,
            interviewPlan: draftProfile?.generated_interview_plan || [],
            topic: draftProfile?.topic,
            skipState: updatedSkipState,
          }
        )
      }

      // ── D. Wrap-up gate ───────────────────────────────────────────
      // Even if LLM tries to wrap up, hold it back when pending revisits exist.
      const wantsToWrapUp = assistantResponse.toLowerCase().includes('let me prepare a summary')
        || assistantResponse.toLowerCase().includes('solid understanding')
      const stillPending = updatedSkipState.skipped_questions.some(s => s.status === 'pending_revisit')
      const isComplete = wantsToWrapUp && !stillPending

      const finalMessages: InterviewMessage[] = [
        ...messagesWithSme,
        { role: 'assistant', content: assistantResponse, timestamp: new Date().toISOString() },
      ]

      await interviewApi.update(interview_id, {
        message_history: finalMessages,
        stage: isComplete ? 'synthesis_review' : 'interview_active',
        draft_profile: { ...draftProfile, skip_state: updatedSkipState },
      })

      return NextResponse.json({
        message: assistantResponse,
        status: isComplete ? 'completed' : 'in_progress',
        skip_recognized: !!skipIntent,
        skip_intent: skipIntent,
        interview_id,
      })
    }

    // --- Synthesize and create KB drafts ---
    if (action === 'synthesize') {
      if (!interview_id || !sme_id) {
        return NextResponse.json(
          { error: 'interview_id and sme_id required' },
          { status: 400 }
        )
      }

      const session = await interviewApi.getById(interview_id)
      if (!session) {
        return NextResponse.json({ error: 'Interview not found' }, { status: 404 })
      }

      const topic: string = session.draft_profile?.topic || 'General Knowledge'
      const messageHistory: InterviewMessage[] = session.message_history || []

      // Save raw transcript (never exposed to end users)
      const docIds: string[] = Array.isArray(uploaded_doc_ids) ? uploaded_doc_ids : []
      const transcript = await transcriptApi.create(sme_id, interview_id, messageHistory, docIds)

      // P1 Issue 4 fix: pass SME profile so routing entries can name the owner.
      // Look up domain_label (human-readable practice area name) from sme_domains.
      const sme = await smeApi.getById(sme_id)
      let domainLabel: string | null = null
      if (sme?.domain) {
        try {
          const { supabaseAdmin } = await import('@/lib/supabase')
          const { data } = await supabaseAdmin
            .from('sme_domains')
            .select('label')
            .eq('value', sme.domain)
            .maybeSingle()
          domainLabel = data?.label ?? null
        } catch { /* fall through */ }
      }
      const smeContext = sme ? {
        full_name: sme.full_name,
        title: sme.title,
        domain: sme.domain,
        domain_label: domainLabel,
      } : null

      // Synthesize — returns array of 3-5 entries (de-duplicated per P1 Issue 5 fix)
      const synthesized = await synthesizeKBEntries(messageHistory, topic, smeContext)

      // ── Framework fallback: ensure every SME-declared topic has at least
      //    one routing entry. Without this, declared topics the SME didn't
      //    deeply discuss in this interview stay invisible to vector search,
      //    and grounded queries on those topics fail with no SME contact.
      //    Generates routing-only (exposable_to_users=false) entries that
      //    direct the user back to the SME for case-specific guidance.
      const declaredTopics: string[] = Array.isArray(sme?.topics) ? sme.topics : []
      const coveredTopics = new Set<string>()
      for (const e of synthesized) {
        const tags = Array.isArray(e.topic_tag) ? e.topic_tag : [e.topic_tag]
        for (const t of tags) coveredTopics.add(String(t).toLowerCase())
      }
      const hasTopicCoverage = (declared: string): boolean => {
        const d = declared.toLowerCase()
        if (coveredTopics.has(d)) return true
        const articleMatch = d.match(/^article_(\d+)/)
        if (articleMatch) {
          const prefix = `article_${articleMatch[1]}_`
          for (const c of coveredTopics) if (c.startsWith(prefix)) return true
        }
        const dTokens = new Set(d.split('_').filter(t => t.length > 2))
        for (const c of coveredTopics) {
          const cTokens = new Set(c.split('_').filter(t => t.length > 2))
          let shared = 0
          for (const t of dTokens) if (cTokens.has(t)) shared++
          if (shared >= 2) return true
        }
        return false
      }
      const humanize = (tag: string): string =>
        tag.replace(/^article_(\d+)_/, 'Article $1 ')
           .replace(/_/g, ' ')
           .replace(/\b(\w)/g, (_m, c) => c.toUpperCase())
           .replace(/\bMez\b/g, 'MEZ').replace(/\bIp\b/g, 'IP').replace(/\bDpa\b/g, 'DPA').replace(/\bPia\b/g, 'PIA')
      const smeFullName = sme?.full_name || 'this SME'
      const domainName = domainLabel || sme?.domain || 'their domain'
      const fallbackEntries = declaredTopics
        .filter(t => !hasTopicCoverage(t))
        .map(t => ({
          topic_tag: t,
          question_framing: `Who handles ${humanize(t)}?`,
          synthesized_answer: `Route to ${smeFullName} (${domainName}). ${humanize(t)} is within their domain; contact them directly for case-specific guidance.`,
          exposable_to_users: false,
        }))
      const allEntries = [...synthesized, ...fallbackEntries]

      // Create each KB entry as a draft
      // LLM returns topic_tag as string; schema v0.2 stores TEXT[] (primary at [0])
      const createdEntries = await Promise.all(
        allEntries.map(entry =>
          kbApi.create({
            sme_id,
            topic_tag: Array.isArray(entry.topic_tag) ? entry.topic_tag : [entry.topic_tag],
            question_framing: entry.question_framing,
            synthesized_answer: entry.synthesized_answer,
            exposable_to_users: entry.exposable_to_users,
            supporting_doc_ids: docIds.length > 0 ? docIds : undefined,
            raw_transcript_id: transcript.transcript_id,
            status: 'draft'
          })
        )
      )

      // Update session: mark completed, store entry refs
      await interviewApi.update(interview_id, {
        stage: 'completed',
        draft_entries: createdEntries.map(e => ({
          entry_id: e.entry_id,
          topic_tag: e.topic_tag
        }))
      })

      return NextResponse.json({
        kb_entries: createdEntries,
        count: createdEntries.length,
        message: 'Knowledge entries synthesized. Please review and approve each entry.'
      })
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })

  } catch (error: any) {
    console.error('Interview API error:', error)
    return NextResponse.json(
      { error: error.message || 'Interview failed' },
      { status: 500 }
    )
  }
}

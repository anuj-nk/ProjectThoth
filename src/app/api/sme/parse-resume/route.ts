// ============================================
// API: /api/sme/parse-resume
// Extract plain text from an uploaded resume file (PDF or TXT).
// Returns { text: string } — caller populates rawInput with it.
// ============================================

import { NextRequest, NextResponse } from 'next/server'
import { PDFParse } from 'pdf-parse'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData()
    const file = formData.get('file') as File | null

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }

    const MAX_BYTES = 10 * 1024 * 1024 // 10 MB
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'File too large (max 10 MB)' }, { status: 400 })
    }

    const name = file.name.toLowerCase()
    const bytes = await file.arrayBuffer()
    const buffer = Buffer.from(bytes)

    let text = ''

    if (name.endsWith('.pdf')) {
      const parser = new PDFParse({ data: buffer })

      try {
        const parsed = await parser.getText()
        text = parsed.text?.trim() ?? ''
      } finally {
        await parser.destroy()
      }
    } else {
      // Treat everything else (txt, md, rtf…) as UTF-8 text
      text = buffer.toString('utf-8').trim()
    }

    if (!text) {
      return NextResponse.json({ error: 'Could not extract any text from the file. Try a different format or paste your info directly.' }, { status: 422 })
    }

    return NextResponse.json({ text })
  } catch (error: any) {
    console.error('parse-resume error:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to parse file' },
      { status: 500 }
    )
  }
}

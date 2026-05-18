import { NextRequest, NextResponse } from 'next/server'
import {
  getActiveDomainsFromDb,
  getTopicsByDomainFromDb,
  getSiblingTopicsFromDb,
} from '@/lib/taxonomy-db'

export async function GET(req: NextRequest) {
  try {
    const domain = req.nextUrl.searchParams.get('domain') || undefined
    const [domains, topics, siblingTopics] = await Promise.all([
      getActiveDomainsFromDb(),
      getTopicsByDomainFromDb(domain, true),
      getSiblingTopicsFromDb(domain, true),
    ])

    return NextResponse.json({ domains, topics, siblingTopics })
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to load taxonomy' },
      { status: 500 }
    )
  }
}

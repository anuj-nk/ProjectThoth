import { NextRequest, NextResponse } from 'next/server'
import { requireBenchmarkAuth } from '@/lib/auth'
import { smeApi } from '@/lib/supabase'
import { dbSmeToSpec } from '@/lib/v1-mappers'
import { ensureDomainExists } from '@/lib/taxonomy-db'

export async function POST(req: NextRequest) {
  const authError = requireBenchmarkAuth(req)
  if (authError) return authError

  try {
    const body = await req.json()
    const { name, specialization, sub_areas, contact_email } = body

    if (!name || !specialization || !sub_areas || !contact_email) {
      return NextResponse.json({ error: 'Missing required fields: name, specialization, sub_areas, contact_email', code: 'MISSING_FIELDS' }, { status: 400 })
    }

    const domain = await ensureDomainExists(specialization)

    const row = await smeApi.create({
      full_name: name,
      domain: domain.value,
      topics: Array.isArray(sub_areas) ? sub_areas : [sub_areas],
      email: contact_email,
      exclusions: [],
      routing_preferences: [],
    })

    return NextResponse.json({ ...dbSmeToSpec(row), specialization: domain.label }, { status: 201 })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  const authError = requireBenchmarkAuth(req)
  if (authError) return authError

  try {
    const rows = await smeApi.getAll()
    return NextResponse.json({ smes: rows.map(dbSmeToSpec) })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}

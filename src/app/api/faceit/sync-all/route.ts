import { NextResponse } from 'next/server'
import { syncAllTeams, summarizeSync } from '@/utilities/faceitSync'
import { authenticateRequest, requireAdmin } from '@/utilities/apiAuth'

/**
 * Bulk sync all FaceIt-enabled teams
 * POST /api/faceit/sync-all
 */
export async function POST(request: Request) {
  const auth = await authenticateRequest()
  if (!auth.success) return auth.response
  const adminCheck = requireAdmin(auth.data.user)
  if (adminCheck) return adminCheck

  try {
    const raw = await request.text()
    let body
    try {
      body = raw.trim() ? JSON.parse(raw) : {}
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 })
    }
    if (!body || Array.isArray(body) || typeof body !== 'object') {
      return NextResponse.json({ success: false, error: 'Expected sync options' }, { status: 400 })
    }
    const leagueId = body.leagueId == null ? undefined : Number(body.leagueId)
    if (leagueId !== undefined && (!Number.isSafeInteger(leagueId) || leagueId <= 0)) {
      return NextResponse.json({ success: false, error: 'Invalid league ID' }, { status: 400 })
    }
    const results = await syncAllTeams({ leagueId })
    const summary = summarizeSync(results)
    return NextResponse.json({ success: !summary.failed, results, summary })
  } catch (error: any) {
    console.error('[FaceIt Bulk Sync] Error:', error)
    return NextResponse.json(
      { 
        success: false, 
        error: error.message || 'Internal server error',
        results: [],
        summary: {
          total: 0,
          successful: 0,
          failed: 0,
          matchesCreated: 0,
          matchesUpdated: 0,
        },
      },
      { status: 500 }
    )
  }
}



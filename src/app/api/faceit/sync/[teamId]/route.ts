import { NextResponse } from 'next/server'
import { syncTeamData } from '@/utilities/faceitSync'
import { authenticateWithAccess, requireStaffManagerAccess } from '@/utilities/apiAuth'

/**
 * POST /api/faceit/sync/[teamId]
 * 
 * Sync a single team from FaceIt.
 * Used by admin manual sync button.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ teamId: string }> }
) {
  try {
    const { teamId: teamIdStr } = await params
    const teamId = Number(teamIdStr)
    
    if (!Number.isSafeInteger(teamId) || teamId <= 0) {
      return NextResponse.json(
        { success: false, error: 'Invalid team ID' },
        { status: 400 }
      )
    }
    
    // Get league IDs from request body
    const body = await request.json()
    const {faceitTeamId, championshipId, leagueId, seasonId, stageId } = body
    
    if (!faceitTeamId || !stageId) {
      return NextResponse.json(
        { success: false, error: 'Missing required FaceIt IDs (faceitTeamId, stageId)' },
        { status: 400 }
      )
    }
    
    // Verify staff-manager-or-above authentication via the resolver
    const auth = await authenticateWithAccess()
    if (!auth.success) return auth.response
    const staffCheck = requireStaffManagerAccess(auth.data.access)
    if (staffCheck) return staffCheck


    const result = await syncTeamData(teamId, faceitTeamId, championshipId, leagueId, seasonId, stageId)
    
    if (result.success) {
      return NextResponse.json(result)
    } else {
      console.error(`[FaceIt API] Team ${teamId} sync failed:`, result.error)
      return NextResponse.json(result, { status: 400 })
    }
    
  } catch (error: any) {
    console.error('[FaceIt API] Single team sync error:', error)
    return NextResponse.json(
      { success: false, error: error.message || 'Internal server error' },
      { status: 500 }
    )
  }
}


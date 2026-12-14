import { fetchSeasonTree } from '@/utilities/faceitApi'
import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest, requireAdmin } from '@/utilities/apiAuth'

/**
 * GET /api/faceit/lookup-championship?stageId=...&seasonId=...&conferenceId=...
 *
 * Looks up the FACEIT Championship ID using the Season Tree API.
 * The championship_id lives on each conference within the stage→conference hierarchy.
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateRequest()
  if (!auth.success) return auth.response
  const adminCheck = requireAdmin(auth.data.user)
  if (adminCheck) return adminCheck

  const { searchParams } = new URL(request.url)
  const stageId = searchParams.get('stageId')
  const seasonId = searchParams.get('seasonId')
  const conferenceId = searchParams.get('conferenceId')

  if (!seasonId) {
    return NextResponse.json(
      { error: 'seasonId is required' },
      { status: 400 }
    )
  }

  try {
    const payload = await fetchSeasonTree(seasonId)
    const choices = []
    for (const region of payload.regions) {
      for (const division of region.divisions || []) {
        for (const stage of division.stages || []) {
          if (stageId && stage.id !== stageId) continue
          for (const conference of stage.conferences || []) {
            if (conferenceId && conference.id !== conferenceId) continue
            if (conference.championship_id) choices.push({
              championshipId: conference.championship_id, conferenceName: conference.name,
              stageId: stage.id, stageName: stage.name, divisionName: division.name, regionName: region.name,
            })
          }
        }
      }
    }
    if (choices.length === 1) return NextResponse.json(choices[0])
    const error = choices.length
      ? 'Multiple championships match. Open the correct stage and conference on FACEIT and paste that standings link.'
      : 'No matching championship found. Check the season, stage and conference in the standings link.'
    return NextResponse.json({ error, championshipId: null }, { status: choices.length ? 409 : 404 })
  } catch (error: any) {
    console.error('[Championship Lookup] Error:', error.message)
    return NextResponse.json(
      { error: 'Failed to lookup championship ID' },
      { status: 502 }
    )
  }
}

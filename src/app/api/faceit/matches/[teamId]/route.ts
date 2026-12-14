import { perspective, teamMatches } from '@/discord/utils/matchCommands'
import { relId } from '@/utilities/productionCoverage'
import type { Where } from 'payload'
import { NextResponse } from 'next/server'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

/**
 * GET /api/faceit/matches/[teamId]
 * 
 * Get FaceIt matches for a team (public endpoint).
 * Returns scheduled matches and recent results.
 * 
 * Query params:
 *   ?season=current (default) or ?season=[seasonId]
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ teamId: string }> }
) {
  try {
    const { teamId: teamIdStr } = await params
    const teamId = Number(teamIdStr)
    
    if (!Number.isSafeInteger(teamId) || teamId <= 0) {
      return NextResponse.json(
        { error: 'Invalid team ID' },
        { status: 400 }
      )
    }
    
    const { searchParams } = new URL(request.url)
    const seasonParam = searchParams.get('season') || 'current'
    
    const payload = await getPayload({ config: configPromise })
    const filters: Where[] = [teamMatches(teamId)]
    if (seasonParam === 'current') {
      const { docs } = await payload.find({
        collection: 'faceit-seasons', depth: 0, pagination: false, sort: '-createdAt',
        where: { team: { equals: teamId }, or: [
          { isActive: { equals: true } }, { inPlayoffs: { equals: true } },
        ] },
      })
      const active = docs.find(s => s.isActive)
      const playoffs = docs.find(s => s.inPlayoffs)
      const seasons: Where[] = []
      if (active) seasons.push({ faceitSeasonId: { equals: active.id } })
      if (playoffs && playoffs.id !== active?.id) seasons.push({
        faceitSeasonId: { equals: playoffs.id }, isPlayoff: { equals: true },
      })
      if (!seasons.length) return NextResponse.json({ scheduled: [], results: [] })
      filters.push({ or: seasons })
    } else {
      const id = Number(seasonParam)
      if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: 'Invalid season ID' }, { status: 400 })
      const season = await payload.findByID({ collection: 'faceit-seasons', id, depth: 0, disableErrors: true })
      if (!season || relId(season.team) !== teamId || (!season.isActive && season.hideHistoricalData)) {
        return NextResponse.json({ error: 'Season not found' }, { status: 404 })
      }
      if (!season.isActive && season.archivedMatches?.length) {
        return NextResponse.json({
          scheduled: [], isArchived: true,
          results: season.archivedMatches.map((match, index) => ({
            id: index, date: match.matchDate, opponent: match.opponent || 'TBD', result: match.result || 'pending',
            score: null, elmtScore: null, opponentScore: null,
            roomLink: match.faceitMatchId ? `https://www.faceit.com/en/ow2/room/${match.faceitMatchId}` : null,
            faceitRoomId: match.faceitMatchId,
          })),
        })
      }
      filters.push({ faceitSeasonId: { equals: id } })
    }

    const [scheduled, results] = await Promise.all([
      payload.find({
        collection: 'matches', depth: 1, sort: 'date', limit: 10,
        where: { and: [...filters, { status: { equals: 'scheduled' } }, { date: { greater_than: new Date().toISOString() } }] },
      }),
      payload.find({
        collection: 'matches', depth: 1, sort: '-date', limit: 10,
        where: { and: [...filters, { status: { equals: 'complete' } }] },
      }),
    ])
    return NextResponse.json({
      scheduled: scheduled.docs.map(match => ({
        id: match.id, date: match.date, opponent: perspective(match, teamId).opponent,
        region: match.region, league: match.league, roomLink: match.faceitLobby,
        faceitRoomId: match.faceitRoomId, isPlayoff: !!match.isPlayoff,
      })),
      results: results.docs.map(match => {
        const { opponent, us, them } = perspective(match, teamId)
        const known = us != null && them != null
        return {
          id: match.id, date: match.date, opponent,
          result: !known ? 'pending' : us === them ? 'draw' : us > them ? 'win' : 'loss',
          score: known ? `${us}-${them}` : null, elmtScore: us, opponentScore: them,
          roomLink: match.faceitLobby, faceitRoomId: match.faceitRoomId, isPlayoff: !!match.isPlayoff,
        }
      }),
    })
  } catch (error: any) {
    console.error('[FaceIt API] Matches error:', error)
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    )
  }
}


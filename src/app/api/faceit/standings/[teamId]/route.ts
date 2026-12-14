import { currentSeasons, placement } from '@/utilities/faceitStandings'
import { NextResponse } from 'next/server'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

/**
 * GET /api/faceit/standings/[teamId]
 *
 * Get current FaceIt standings for a team (public endpoint).
 * Returns current season + historical seasons.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ teamId: string }> }) {
  try {
    const { teamId: teamIdStr } = await params
    const teamId = Number(teamIdStr)

    if (!Number.isSafeInteger(teamId) || teamId <= 0) {
      return NextResponse.json({ error: 'Invalid team ID' }, { status: 400 })
    }

    const payload = await getPayload({ config: configPromise })

    const { docs } = await payload.find({
      collection: 'faceit-seasons',
      select: { archivedMatches: false },
      where: { team: { equals: teamId } },
      pagination: false,
      depth: 0,
      sort: '-createdAt',
    })
    const currentSeason = currentSeasons(docs).get(teamId)
    const playoffSeason = currentSeason?.inPlayoffs ? currentSeason : null
    const filteredHistory = docs.filter(
      (s) => !s.isActive && !s.hideHistoricalData && s.id !== currentSeason?.id,
    )
    const team = await payload.findByID({
      collection: 'teams',
      id: teamId,
      depth: 0,
      disableErrors: true,
    })
    const withdrawn = !!team?.faceitWithdrawn

    const response = {
      withdrawn,
      currentSeason: currentSeason
        ? {
            season: currentSeason.seasonName,
            ...placement(currentSeason.standings),
            totalTeams: currentSeason.standings?.totalTeams,
            record:
              currentSeason.standings?.wins == null || currentSeason.standings?.losses == null
                ? 'Pending'
                : `${currentSeason.standings?.wins}-${currentSeason.standings?.losses}`,
            wins: currentSeason.standings?.wins,
            losses: currentSeason.standings?.losses,
            ties: currentSeason.standings?.ties,
            points: currentSeason.standings?.points,
            division: currentSeason.division,
            region: currentSeason.region,
            lastSynced: currentSeason.lastSynced,
          }
        : null,
      playoff: playoffSeason
        ? {
            season: playoffSeason.seasonName,
            record: `${playoffSeason.playoffStandings?.wins || 0}-${playoffSeason.playoffStandings?.losses || 0}`,
            wins: playoffSeason.playoffStandings?.wins || 0,
            losses: playoffSeason.playoffStandings?.losses || 0,
            eliminated: playoffSeason.playoffStandings?.eliminated || false,
            division: playoffSeason.division,
            region: playoffSeason.region,
          }
        : null,
      historicalSeasons: filteredHistory.map((season) => ({
        season: season.seasonName,
        ...placement(season.standings),
        totalTeams: season.standings?.totalTeams,
        record:
          season.standings?.wins == null || season.standings?.losses == null
            ? 'Pending'
            : `${season.standings?.wins}-${season.standings?.losses}`,
        wins: season.standings?.wins,
        losses: season.standings?.losses,
        points: season.standings?.points,
        division: season.division,
        region: season.region,
      })),
    }

    return NextResponse.json(response)
  } catch (error) {
    console.error('[FaceIt API] Standings error:', error)
    return NextResponse.json({ error: 'Unable to load FACEIT standings' }, { status: 500 })
  }
}

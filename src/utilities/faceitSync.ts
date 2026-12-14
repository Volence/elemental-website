import { getPayload } from 'payload'
import configPromise from '@payload-config'
import type { Team, FaceitSeason } from '@/payload-types'
import { normalizeDivision, normalizeRegion } from './faceitRollover'
import { withKeyedLock } from './keyedLock'
import { relId } from './productionCoverage'
import { fetchStageStandings, fetchChampionshipMatches, fetchSeasonTree } from './faceitApi'
import { prepareGames, recordFor, writeGames, writeTeamSync } from './faceitMatchSync'
import { selectFaceitSeason } from './activeFaceitSeason'

interface PlayoffChampionship {
  championshipId: string
  stageId: string
  conferenceName: string
  divisionName: string
  regionCode: string
}

interface SyncResult {
  lastSynced?: string
  teamName?: string
  success: boolean
  error?: string
  teamId?: number
  team?: string
  matchesCreated?: number
  matchesUpdated?: number
  seasonUpdated?: boolean
  standingsPending?: boolean
}

function discoverPlayoffChampionships(tree: any): PlayoffChampionship[] {
  const results: PlayoffChampionship[] = []

  if (!tree?.regions) return results

  for (const region of tree.regions) {
    for (const division of region.divisions || []) {
      for (const stage of division.stages || []) {
        const isPlayoff =
          stage.bracket_style === 'doubleElimination' ||
          (stage.name && stage.name.toLowerCase().includes('playoff'))

        for (const conference of stage.conferences || []) {
          const bs = conference.bracket_style
          const isPlayoffConf = isPlayoff || bs === 'doubleElimination'
          if (!isPlayoffConf || !conference.championship_id) continue

          results.push({
            championshipId: conference.championship_id,
            stageId: stage.id,
            conferenceName: conference.name,
            divisionName: division.name,
            regionCode: region.code || region.name,
          })
        }
      }
    }
  }

  return results
}

function message(error: unknown) {
  if (error instanceof Error && !error.message.startsWith('Failed query:')) return error.message
  console.error('[FACEIT] Sync failed', error)
  return 'Could not save FACEIT data. Please retry.'
}

function savedLeague(team: Team, faceitTeamId: string) {
  if (!team.faceitEnabled || team.active === false || team.faceitWithdrawn)
    throw new Error('Team is inactive, withdrawn or FACEIT is disabled')
  const league = team.currentFaceitLeague
  if (!league || typeof league !== 'object' || league.isActive === false)
    throw new Error('Select an active FACEIT league')
  if (!team.faceitTeamId || team.faceitTeamId !== faceitTeamId)
    throw new Error('Save the FACEIT team ID and reload before syncing')
  if (!league.stageId || !league.championshipId)
    throw new Error('The saved league needs a stage and championship ID')
  return league
}

async function refreshChannel() {
  try {
    const { updateFaceitChannel } = await import('@/discord/services/faceitUpdates')
    await updateFaceitChannel()
    return true
  } catch (error) {
    console.warn('[FACEIT] Channel refresh failed', error)
    return false
  }
}

export async function syncTeamData(
  teamId: number,
  faceitTeamId: string,
  championshipId?: string,
  leagueId?: string,
  seasonId?: string,
  stageId?: string,
  stageCache = new Map<string, ReturnType<typeof fetchStageStandings>>(),
): Promise<SyncResult> {
  return withKeyedLock('faceit-team:' + teamId, async () => {
    try {
      const payload = await getPayload({ config: configPromise })
      const team = await payload.findByID({ collection: 'teams', id: teamId, depth: 1 })
      const league = savedLeague(team, faceitTeamId)
      const requested = { championshipId, leagueId, seasonId, stageId }
      if (
        Object.entries(requested).some(
          ([key, value]) => value != null && value !== league[key as keyof typeof requested],
        )
      ) {
        throw new Error('League settings changed. Save the team and reload before syncing.')
      }

      // Share standings within this run only. A retry must make a fresh request.
      if (!stageCache.has(league.stageId))
        stageCache.set(league.stageId, fetchStageStandings(league.stageId))
      const [table, matches] = await Promise.all([
        stageCache.get(league.stageId)!,
        fetchChampionshipMatches(faceitTeamId, league.championshipId!),
      ])
      const row = table.find((s) => s.premade_team_id === faceitTeamId)
      if (
        row &&
        ![row.won, row.lost, row.matches, row.tied ?? 0].every(
          (n) => Number.isSafeInteger(n) && n >= 0,
        )
      ) {
        throw new Error('Invalid FACEIT standings for this team')
      }
      // A new season can have fixtures before standings are published.
      const games = await prepareGames(matches, faceitTeamId, table)
      if (!row && !games.length)
        throw new Error('No standings or fixtures for this team in the saved league')
      const standingsPending =
        table.length === 0 &&
        games.every((game) => game.status === 'scheduled' && Date.parse(game.date) > Date.now())
      const lastSynced = new Date().toISOString()
      const result = await writeTeamSync(payload, teamId, async (req, notices) => {
        const current = await payload.findByID({ collection: 'teams', id: teamId, depth: 1, req })
        const saved = savedLeague(current, faceitTeamId)
        if (
          saved.id !== league.id ||
          saved.updatedAt !== league.updatedAt ||
          saved.stageId !== league.stageId ||
          saved.championshipId !== league.championshipId
        )
          throw new Error('League changed during sync. Please retry.')
        const season = await selectFaceitSeason(
          payload,
          req,
          teamId,
          faceitTeamId,
          saved,
          row
            ? {
                standings: {
                  currentRank: row.matches > 0 ? row.rank_start : null,
                  rankEnd: row.matches > 0 ? (row.rank_end ?? null) : null,
                  totalTeams: table.length,
                  wins: row.won,
                  losses: row.lost,
                  ties: row.tied ?? 0,
                  points: row.points,
                  matchesPlayed: row.matches,
                },
                lastSynced,
              }
            : {},
        )
        if (relId(current.currentFaceitSeason) !== season.id) {
          await payload.update({
            collection: 'teams',
            id: teamId,
            req,
            depth: 0,
            context: { skipDiscordUpdate: true },
            data: { currentFaceitSeason: season.id },
          })
        }
        return writeGames(payload, req, notices, current, season, games)
      })
      try {
        const { postOrUpdateTeamCard } = await import('@/discord/services/teamCards')
        await postOrUpdateTeamCard({ teamId })
      } catch (error) {
        console.warn('[FACEIT] Card refresh failed', error)
      }
      return {
        teamId,
        team: team.name,
        ...result,
        seasonUpdated: !!row,
        ...(row
          ? { success: true, lastSynced }
          : standingsPending
            ? { success: true, standingsPending: true }
            : { success: false, error: 'Fixtures synced. Standings unavailable for this team.' }),
      }
    } catch (error) {
      return { success: false, teamId, error: message(error) }
    }
  })
}

export async function syncAllTeams(
  options: { leagueId?: number; region?: string; refreshChannel?: boolean } = {},
) {
  const payload = await getPayload({ config: configPromise })
  const { docs } = await payload.find({
    collection: 'teams',
    depth: 1,
    pagination: false,
    where: {
      active: { not_equals: false },
      faceitEnabled: { equals: true },
      faceitWithdrawn: { not_equals: true },
      currentFaceitLeague: options.leagueId ? { equals: options.leagueId } : { exists: true },
      ...(options.region ? { region: { equals: options.region } } : {}),
    },
  })
  const results: SyncResult[] = []
  const stageCache = new Map<string, ReturnType<typeof fetchStageStandings>>()
  for (const team of docs) {
    const league = typeof team.currentFaceitLeague === 'object' ? team.currentFaceitLeague : null
    if (league?.isActive === false) continue
    if (results.length) await new Promise((resolve) => setTimeout(resolve, 1000))
    const result = await syncTeamData(
      team.id,
      team.faceitTeamId || '',
      league?.championshipId ?? undefined,
      league?.leagueId,
      league?.seasonId,
      league?.stageId,
      stageCache,
    )
    results.push({ ...result, teamName: team.name, team: team.name })
  }
  if (options.refreshChannel !== false && results.some((r) => r.success)) await refreshChannel()
  return results
}

export function syncTeamsByRegion(region: string) {
  return syncAllTeams({ region })
}

export function summarizeSync(results: SyncResult[]) {
  const successful = results.filter((r) => r.success).length
  return {
    total: results.length,
    successful,
    failed: results.length - successful,
    matchesCreated: results.reduce((n, r) => n + (r.matchesCreated || 0), 0),
    matchesUpdated: results.reduce((n, r) => n + (r.matchesUpdated || 0), 0),
  }
}

function bracketFor(season: FaceitSeason, brackets: PlayoffChampionship[]) {
  const candidates = brackets.filter(
    (b) =>
      (normalizeDivision(b.divisionName) ?? b.divisionName) === season.division &&
      (normalizeRegion(b.regionCode) ?? b.regionCode) === season.region,
  )
  const saved = candidates.find((b) => b.championshipId === season.playoffChampionshipId)
  if (saved) return saved
  if (candidates.length < 2) return candidates[0]
  const matching = candidates.filter(
    (b) => season.conference && b.conferenceName?.toLowerCase() === season.conference.toLowerCase(),
  )
  if (matching.length === 1) return matching[0]
  throw new Error('Multiple playoff brackets match the team')
}

export async function syncPlayoffs() {
  const stats = { teamsChecked: 0, teamsInPlayoffs: 0, matchesCreated: 0, matchesUpdated: 0 }
  const errors: string[] = []
  try {
    const payload = await getPayload({ config: configPromise })
    const { docs } = await payload.find({
      collection: 'faceit-seasons',
      pagination: false,
      depth: 1,
      sort: '-createdAt',
      where: {
        or: [
          { isActive: { equals: true } },
          { inPlayoffs: { equals: true } },
          {
            archivedAt: { greater_than_equal: new Date(Date.now() - 90 * 86400000).toISOString() },
          },
        ],
      },
    })
    // Only the latest season can enter playoffs once regular play closes.
    const covered = new Set(docs.filter((s) => s.isActive).map((s) => relId(s.team)))
    const trees = new Map<string, Promise<PlayoffChampionship[]>>()
    for (const season of docs) {
      if (!season.isActive && covered.has(relId(season.team))) continue
      covered.add(relId(season.team))
      const sid = season.seasonId
      if (!sid || !season.faceitTeamId) continue
      if (!season.isActive && !season.inPlayoffs && season.playoffStandings?.eliminated) continue
      try {
        const team =
          typeof season.team === 'object'
            ? season.team
            : await payload.findByID({ collection: 'teams', id: season.team, depth: 0 })
        if (!team.faceitEnabled || team.active === false || team.faceitWithdrawn) continue
        stats.teamsChecked++
        if (!trees.has(sid)) trees.set(sid, fetchSeasonTree(sid).then(discoverPlayoffChampionships))
        const bracket = bracketFor(season, await trees.get(sid)!)
        if (!bracket) continue
        await withKeyedLock('faceit-team:' + team.id, async () => {
          const matches = await fetchChampionshipMatches(
            season.faceitTeamId,
            bracket.championshipId,
          )
          const games = await prepareGames(matches, season.faceitTeamId)
          if (!games.length) return
          const counts = await writeTeamSync(payload, team.id, async (req, notices) => {
            const saved = await payload.findByID({
              collection: 'teams',
              id: team.id,
              depth: 0,
              req,
            })
            if (
              !saved.faceitEnabled ||
              saved.active === false ||
              saved.faceitWithdrawn ||
              (relId(saved.currentFaceitSeason) && relId(saved.currentFaceitSeason) !== season.id)
            )
              throw new Error('Team changed during playoff sync')
            const current = await payload.findByID({
              collection: 'faceit-seasons',
              id: season.id,
              depth: 0,
              req,
            })
            if (
              current.seasonId !== sid ||
              current.faceitTeamId !== season.faceitTeamId ||
              relId(current.team) !== team.id
            ) {
              throw new Error('Playoff season changed during sync')
            }
            const record = recordFor(games)
            const previous = current.playoffStandings
            const complete =
              record.wins + record.losses >= (previous?.wins ?? 0) + (previous?.losses ?? 0)
            await payload.update({
              collection: 'faceit-seasons',
              id: season.id,
              req,
              depth: 0,
              data: {
                inPlayoffs: true,
                playoffChampionshipId: bracket.championshipId,
                playoffStageId: bracket.stageId,
                ...(complete
                  ? { playoffStandings: { ...record, eliminated: record.losses >= 2 } }
                  : {}),
              },
            })
            return writeGames(payload, req, notices, team, current, games, true)
          })
          stats.matchesCreated += counts.matchesCreated
          stats.matchesUpdated += counts.matchesUpdated
          stats.teamsInPlayoffs++
        })
      } catch (error) {
        errors.push('Season ' + season.id + ' - ' + message(error))
      }
    }
    if (!(await refreshChannel())) errors.push('Discord standings refresh failed')
  } catch (error) {
    errors.push(message(error))
  }
  return { success: !errors.length, error: errors.length ? errors.join(', ') : undefined, ...stats }
}

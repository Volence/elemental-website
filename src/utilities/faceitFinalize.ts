import type { Payload } from 'payload'

/**
 * Finalize one FACEIT league template: archive every linked team season's
 * match history, mark the seasons and the league inactive. Shared by the
 * finalize-season route and the season rollover.
 */

import { sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import {
  fetchStageStandings,
  fetchChampionshipMatches,
  fetchOpponentName,
  matchTime,
  type FaceitMatch,
} from './faceitApi'
export type { FaceitMatch } from './faceitApi'

export interface ArchivedMatch {
  matchDate: string
  opponent: string
  result: 'win' | 'loss' | 'pending'
  faceitMatchId: string
}

export interface FinalizeDeps {
  fetchStandingsTeamNames(stageId: string): Promise<Map<string, string>>
  fetchMatches(teamId: string, championshipId: string): Promise<FaceitMatch[]>
  fetchTeamName(teamId: string): Promise<string>
}

export interface FinalizeLeagueResult {
  seasonsArchived: number
  matchesArchived: number
  errors: string[]
}

export const defaultFinalizeDeps: FinalizeDeps = {
  async fetchStandingsTeamNames(stageId) {
    const table = await fetchStageStandings(stageId)
    return new Map(table.filter((row) => row.name).map((row) => [row.premade_team_id, row.name]))
  },
  fetchMatches: fetchChampionshipMatches,
  async fetchTeamName(id) {
    return (await fetchOpponentName(id)) || 'Unknown'
  },
}

/** Pure: FACEIT matches to archive rows. Unknown or missing opponents read as BYE. */
export function buildArchivedMatches(
  matches: FaceitMatch[],
  faceitTeamId: string,
  names: Map<string, string>,
): ArchivedMatch[] {
  const rows: ArchivedMatch[] = []
  for (const match of matches) {
    if (match.status === 'dummy' || !match.origin?.id || /^cancel(l)?ed$/i.test(match.status))
      continue
    const matchDate =
      matchTime(match.origin.schedule) ??
      matchTime(match.origin.startedAt) ??
      matchTime(match.origin.finishedAt)
    if (!matchDate) continue
    const opponentId = match.factions.find((f) => f.id !== faceitTeamId)?.id || ''
    let opponent = opponentId ? names.get(opponentId) : undefined
    if (!opponent || opponent === 'Unknown') opponent = 'BYE'
    const finished = match.status === 'finished'
    rows.push({
      matchDate,
      opponent,
      result:
        finished && match.winner === faceitTeamId
          ? 'win'
          : finished && opponentId && match.winner === opponentId
            ? 'loss'
            : 'pending',
      faceitMatchId: match.origin.id,
    })
  }
  return rows.filter(
    (m, i, self) => i === self.findIndex((x) => x.faceitMatchId === m.faceitMatchId),
  )
}

export async function finalizeLeague(
  payload: Payload,
  league: { id: number; name: string; stageId?: string | null; championshipId?: string | null },
  deps: FinalizeDeps = defaultFinalizeDeps,
): Promise<FinalizeLeagueResult> {
  const result: FinalizeLeagueResult = { seasonsArchived: 0, matchesArchived: 0, errors: [] }

  const seasons = await payload.find({
    collection: 'faceit-seasons',
    where: { faceitLeague: { equals: league.id } },
    depth: 0,
    pagination: false,
    overrideAccess: true,
  })
  const plans: Array<{ id: number; rows: ArchivedMatch[] }> = []
  const names =
    league.stageId && seasons.docs.length
      ? await deps.fetchStandingsTeamNames(league.stageId)
      : new Map<string, string>()
  for (const season of seasons.docs) {
    try {
      if (season.archivedAt && !season.isActive) continue
      const championshipId = season.championshipId || league.championshipId
      const teamId = season.faceitTeamId
      if (!teamId || !championshipId) throw new Error('Missing team or championship ID')
      const matches = await deps.fetchMatches(teamId, championshipId)
      for (const match of matches) {
        if (match.status === 'dummy') continue
        if (!match.factions.some((f) => f.id === teamId))
          throw new Error('Wrong team in match feed')
        const id = match.factions.find((f) => f.id !== teamId)?.id
        if (id && !names.has(id) && id.toLowerCase() !== 'bye') {
          const name = await deps.fetchTeamName(id)
          names.set(id, name && name !== 'Unknown' ? name : 'Unknown (' + id.slice(0, 8) + ')')
        }
      }
      const rows = buildArchivedMatches(matches, teamId, names)
      if (
        !rows.length ||
        rows.length < (season.archivedMatches?.length ?? 0) ||
        rows.length < (season.standings?.matchesPlayed ?? 0)
      ) {
        throw new Error(
          'Empty or incomplete match history. Check the championship before finalizing.',
        )
      }
      plans.push({ id: season.id, rows })
    } catch (err) {
      result.errors.push('Season ' + season.id + ' — ' + (err as Error).message)
    }
  }
  if (result.errors.length) return result

  // Fetches are complete before locking. Archive all team seasons and close
  // their league together, including on older installations with serial row IDs.
  const db = payload.db
  const transactionID = await db.beginTransaction()
  if (transactionID == null) throw new Error('Archiving requires a database transaction')
  try {
    const tx = db.sessions?.[transactionID]?.db as Pick<NodePgDatabase, 'execute'> | undefined
    if (!tx) throw new Error('Missing archive transaction')
    const req = { transactionID }
    const schema = await tx.execute(sql`SELECT data_type FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'faceit_seasons_archived_matches' AND column_name = 'id'`)
    const serial = schema.rows[0]?.data_type === 'integer'
    await tx.execute(sql`SELECT id FROM faceit_leagues WHERE id = ${league.id} FOR UPDATE`)
    await tx.execute(
      sql`SELECT id FROM faceit_seasons WHERE faceit_league_id = ${league.id} ORDER BY id FOR UPDATE`,
    )
    const current = await payload.find({
      collection: 'faceit-seasons',
      req,
      depth: 0,
      pagination: false,
      where: { faceitLeague: { equals: league.id } },
    })
    if (
      current.docs.length !== seasons.docs.length ||
      seasons.docs.some(
        (s) => !current.docs.some((c) => c.id === s.id && c.updatedAt === s.updatedAt),
      )
    ) {
      throw new Error('Season data changed during archive. Retry finalization.')
    }
    for (const { id, rows } of plans) {
      const archivedAt = new Date().toISOString()
      if (serial) {
        await tx.execute(sql`UPDATE faceit_seasons SET is_active = false, archived_at = ${archivedAt},
          updated_at = ${archivedAt} WHERE id = ${id}`)
        await tx.execute(sql`DELETE FROM faceit_seasons_archived_matches WHERE _parent_id = ${id}`)
        for (const [index, m] of rows.entries()) {
          await tx.execute(sql`INSERT INTO faceit_seasons_archived_matches
            (_order, _parent_id, match_date, opponent, result, faceit_match_id)
            VALUES (${index + 1}, ${id}, ${m.matchDate}, ${m.opponent}, ${m.result}, ${m.faceitMatchId})`)
        }
      } else {
        await payload.update({
          collection: 'faceit-seasons',
          id,
          req,
          depth: 0,
          data: { isActive: false, archivedAt, archivedMatches: rows },
        })
      }
    }
    await payload.update({
      collection: 'faceit-leagues',
      id: league.id,
      req,
      data: { isActive: false },
      overrideAccess: true,
    })
    await db.commitTransaction(transactionID)
  } catch (err) {
    await db.rollbackTransaction(transactionID)
    console.error('[FACEIT] Archive rolled back', err)
    throw new Error('Failed to save the archive. No changes were committed for this league.')
  }
  return {
    seasonsArchived: plans.length,
    matchesArchived: plans.reduce((n, p) => n + p.rows.length, 0),
    errors: [],
  }
}

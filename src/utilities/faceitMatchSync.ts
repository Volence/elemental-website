import type { Payload } from 'payload'
import type { FaceitSeason, Match, Team } from '@/payload-types'
import { sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { relId, roleIds } from './productionCoverage'
import {
  fetchMapScore,
  fetchOpponentName,
  matchTime,
  type FaceitMatch,
  type Standing,
} from './faceitApi'
import type { notifyMatchRescheduled } from '@/discord/services/matchRescheduleNotifier'

type Notification = Parameters<typeof notifyMatchRescheduled>[0]
type Request = { transactionID: number | string }
type Game = {
  room: string
  date: string
  scheduled: boolean
  opponentId: string
  name?: string
  status: Match['status']
  score?: NonNullable<Match['score']>
  winner?: boolean
}

export async function prepareGames(
  matches: FaceitMatch[],
  teamId: string,
  standings: Standing[] = [],
) {
  const names = new Map(standings.filter((s) => s.name).map((s) => [s.premade_team_id, s.name]))
  const lookedUp = new Set<string>()
  const games: Game[] = []
  for (const game of matches) {
    const room = game.origin?.id
    if (game.status === 'dummy' || !room) continue
    if (!game.factions?.some((f) => f.id === teamId))
      throw new Error(`FACEIT room ${room} has no matching participant`)
    const scheduled = matchTime(game.origin?.schedule)
    const finished = game.status === 'finished'
    const date =
      scheduled ?? (finished ? matchTime(game.origin?.startedAt ?? game.origin?.finishedAt) : null)
    if (!date) {
      if (game.origin?.schedule != null) throw new Error(`Invalid date for room ${room}`)
      continue
    }
    const opponentId = game.factions.find((f) => f.id !== teamId)?.id || 'bye'
    const bye = opponentId.toLowerCase() === 'bye'
    if (!bye && !names.get(opponentId) && !lookedUp.has(opponentId)) {
      lookedUp.add(opponentId)
      const name = await fetchOpponentName(opponentId)
      if (name) names.set(opponentId, name)
    }
    const score = finished && !bye ? await fetchMapScore(game, teamId) : undefined
    const winner =
      finished && !bye
        ? game.winner === teamId
          ? true
          : game.winner === opponentId
            ? false
            : undefined
        : undefined
    const cancelled = [game.status, game.origin?.state].some((v) => /^cancel(l)?ed$/i.test(v ?? ''))
    games.push({
      room,
      date,
      scheduled: !!scheduled,
      opponentId,
      name: bye ? 'BYE' : names.get(opponentId),
      status: cancelled ? 'cancelled' : finished ? 'complete' : 'scheduled',
      score,
      winner,
    })
  }
  return games
}

export function recordFor(games: Game[]) {
  let wins = 0,
    losses = 0
  for (const game of games) {
    if (game.status !== 'complete') continue
    if (game.winner === true) wins++
    else if (game.winner === false) losses++
    else if (game.score?.elmtScore != null && game.score.opponentScore != null) {
      if (game.score.elmtScore > game.score.opponentScore) wins++
      if (game.score.elmtScore < game.score.opponentScore) losses++
    }
  }
  return { wins, losses }
}

// Fetch remote data before acquiring database locks. Production signups use
// the same match row locks, so an overlapping edit cannot restore old lists.
export async function writeTeamSync<T>(
  payload: Payload,
  teamId: number,
  work: (req: Request, notifications: Notification[]) => Promise<T>,
): Promise<T> {
  const db = payload.db
  const transactionID = await db.beginTransaction()
  if (transactionID == null) throw new Error('FACEIT sync needs a database transaction')
  const notifications: Notification[] = []
  let result: T
  try {
    const tx = db.sessions?.[transactionID]?.db as Pick<NodePgDatabase, 'execute'> | undefined
    if (!tx) throw new Error('Missing FACEIT team transaction')
    await tx.execute(sql`SELECT id FROM teams WHERE id = ${teamId} FOR UPDATE`)
    result = await work({ transactionID }, notifications)
    await db.commitTransaction(transactionID)
  } catch (err) {
    await db.rollbackTransaction(transactionID)
    throw err
  }
  for (const info of notifications) {
    try {
      const { notifyMatchRescheduled } = await import('@/discord/services/matchRescheduleNotifier')
      await notifyMatchRescheduled(info)
    } catch (err) {
      console.error('[FACEIT] Reschedule notification failed', err)
    }
  }
  return result
}

function reschedule(existing: Match, date: string, notifications: Notification[]) {
  const pw = existing.productionWorkflow || {}
  const staff = new Set(
    roleIds([
      ...(pw.observerSignups ?? []),
      ...(pw.producerSignups ?? []),
      ...(pw.assignedObservers ?? []),
      ...(pw.assignedDirectors ?? []),
      ...(pw.assignedProducers ?? []),
      ...(pw.casterSignups ?? []).map((c) => c.user),
      ...(pw.assignedCasters ?? []).map((c) => c.user),
    ]),
  )
  if (staff.size)
    notifications.push({
      matchId: existing.id,
      matchTitle: existing.title || existing.opponent || 'Match',
      oldDate: existing.date,
      newDate: date,
      affectedStaffIds: [...staff],
    })
  return {
    ...pw,
    observerSignups: [],
    producerSignups: [],
    casterSignups: [],
    assignedObservers: [],
    assignedDirectors: [],
    assignedProducers: [],
    assignedCasters: [],
    placeholderStaff: [],
    coverageStatus: 'none' as const,
    dateChanged: true,
    previousDate: existing.date,
  }
}

export async function writeGames(
  payload: Payload,
  req: Request,
  notifications: Notification[],
  team: Team,
  season: FaceitSeason,
  games: Game[],
  playoff = false,
) {
  let matchesCreated = 0,
    matchesUpdated = 0
  if (!games.length) return { matchesCreated, matchesUpdated }
  const rooms = games.map((g) => g.room)
  const tx = payload.db.sessions?.[req.transactionID]?.db as
    Pick<NodePgDatabase, 'execute'> | undefined
  if (!tx) throw new Error('Missing FACEIT match transaction')
  await tx.execute(sql`SELECT id FROM matches WHERE faceit_match_id IN (${sql.join(
    rooms.map((id) => sql`${id}`),
    sql`, `,
  )})
    OR faceit_room_id IN (${sql.join(
      rooms.map((id) => sql`${id}`),
      sql`, `,
    )}) ORDER BY id FOR UPDATE`)
  const { docs } = await payload.find({
    collection: 'matches',
    req,
    pagination: false,
    depth: 0,
    where: { or: [{ faceitMatchId: { in: rooms } }, { faceitRoomId: { in: rooms } }] },
  })
  for (const game of games) {
    // Never guess by start time: unrelated shows and scrims can be in the same slot.
    const candidates = docs.filter(
      (m) =>
        (m.faceitMatchId || m.faceitRoomId) === game.room &&
        (relId(m.team1Internal ?? m.team) === team.id ||
          (m.team2Type === 'internal' && relId(m.team2Internal) === team.id)),
    )
    if (candidates.length > 1) throw new Error(`Duplicate matches for FACEIT room ${game.room}`)
    const existing = candidates[0]
    const second = existing?.team2Type === 'internal' && relId(existing.team2Internal) === team.id
    const derby =
      second &&
      existing.team1Type !== 'external' &&
      !!relId(existing.team1Internal ?? existing.team)
    const opponent =
      game.name ||
      existing?.team2External ||
      existing?.opponent ||
      `Unknown (${game.opponentId.slice(0, 8)})`
    const base = {
      date: !game.scheduled && existing?.date ? existing.date : game.date,
      region: season.region,
      league: season.division,
      season: season.seasonName + (playoff ? ' Playoffs' : ''),
      status: game.status,
      matchType: 'team-match' as const,
      faceitMatchId: game.room,
      faceitRoomId: game.room,
      faceitSeasonId: season.id,
      faceitLobby: `https://www.faceit.com/en/ow2/room/${game.room}`,
      syncedFromFaceit: true,
      isPlayoff: playoff,
    }
    const old = existing?.score
    const known =
      old?.elmtScore != null &&
      old.opponentScore != null &&
      (old.elmtScore > 0 || old.opponentScore > 0)
    const fallback =
      game.winner == null || known
        ? undefined
        : { elmtScore: game.winner ? 1 : 0, opponentScore: game.winner ? 0 : 1 }
    const score = game.score ?? fallback
    if (!existing) {
      await payload.create({
        collection: 'matches',
        req,
        depth: 0,
        data: {
          ...base,
          team: team.id,
          team1Type: 'internal',
          team1Internal: team.id,
          team2Type: 'external',
          team2External: opponent,
          opponent,
          ...(score ? { score } : {}),
        },
      })
      matchesCreated++
      continue
    }
    if (existing.matchType && existing.matchType !== 'team-match')
      throw new Error(`Room ${game.room} is linked to a different event type`)
    if (existing.status === 'cancelled' && game.status === 'scheduled') continue
    if (
      existing.status === 'complete' &&
      game.status === 'scheduled' &&
      (known || existing.productionWorkflow?.isArchived)
    )
      continue
    const data: Partial<Match> = { ...base }
    if (derby) {
      // One stored score is always from side one's perspective.
      data.faceitSeasonId = relId(existing.faceitSeasonId)
      data.season = existing.season
      data.league = existing.league
      data.region = existing.region
    }
    if (!second && existing.team2Type !== 'internal') {
      Object.assign(data, {
        team1Type: 'internal',
        team1Internal: team.id,
        team2Type: 'external',
        team2External: opponent,
        opponent,
      })
    }
    if (score)
      data.score = derby
        ? { elmtScore: score.opponentScore, opponentScore: score.elmtScore }
        : score
    const moved = Math.abs(Date.parse(existing.date) - Date.parse(base.date)) >= 60_000
    if (
      moved &&
      game.status === 'scheduled' &&
      existing.status === 'scheduled' &&
      !existing.productionWorkflow?.isArchived
    ) {
      data.productionWorkflow = reschedule(existing, base.date, notifications)
    }
    const changed = Object.entries(data).some(([key, value]) => {
      if (key === 'date') return Date.parse(existing.date) !== Date.parse(base.date)
      if (key === 'score')
        return (
          old?.elmtScore !== data.score?.elmtScore ||
          old?.opponentScore !== data.score?.opponentScore
        )
      return existing[key as keyof Match] !== value
    })
    if (!changed) continue
    await payload.update({ collection: 'matches', id: existing.id, data, req, depth: 0 })
    matchesUpdated++
  }
  return { matchesCreated, matchesUpdated }
}

import { loadMapTeams } from '@/lib/scrim-analytics/map-teams'
import { Prisma } from '../../../../generated/prisma/client'
import { finalStatsSql } from '@/lib/scrim-parser/final-stats'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { round } from '@/lib/scrim-parser/utils'
import { resolvePlayerStatsTarget } from '@/lib/scrim-parser/player-identity'
import { heroKeySql } from '@/lib/scrim-parser/hero-era'
import { getUserScope } from '@/access/scrimScope'
import { getPlayerDetail, getPlayerDetailByPerson } from './detail'

// ────────────────────────────────────────────────────────────────────────
// GET /api/player-stats
// ────────────────────────────────────────────────────────────────────────

// Helper: get all scrim IDs for a set of Payload team IDs (parameterized)
async function getScopedScrimIds(teamIds: number[]): Promise<number[]> {
  const rows = await prisma.$queryRaw<Array<{ id: number }>>`
    SELECT id FROM scrim_scrims
    WHERE "payloadTeamId" = ANY(${teamIds}::int[])
       OR "payloadTeamId2" = ANY(${teamIds}::int[])
  `
  return rows.map(r => r.id)
}

interface PlayerListRow {
  display_name: string
  person_id: number | null
  latest_map: number
  player_team: string
  maps_played: number
  total_elims: number
  total_deaths: number
  total_damage: number
  total_healing: number
  total_fb: number
  most_played_hero: string
  aliases: string
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const playerName = url.searchParams.get('player')
  const personIdStr = url.searchParams.get('personId')
  const range = url.searchParams.get('range') ?? 'last20'

  // Get user scope for data filtering
  const scope = await getUserScope()
  if (!scope) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const personId = personIdStr === null ? null : Number(personIdStr)
  if (personId !== null && (!Number.isSafeInteger(personId) || personId < 1 || String(personId) !== personIdStr)) {
    return NextResponse.json({ error: 'Invalid person ID' }, { status: 400 })
  }

  // A signed-in person with no scrim access at all (no team, not an external uploader) still
  // owns their own stats page. They may read exactly one thing: themselves.
  const hasScrimAccess = scope.isFullAccess || scope.teamIds.length > 0 || scope.canUploadExternalScrims
  if (!hasScrimAccess) {
    if (personId === scope.personId) {
      return getPlayerDetailByPerson(personId, range)
    }
    return NextResponse.json({ error: 'Access denied - you can only view your own stats' }, { status: 403 })
  }

  // Pre-compute scoped scrim IDs (parameterized, no string interpolation)
  let scopedScrimIds: number[] | null = null
  if (!scope.isFullAccess) {
    const teamScrimIds =
      scope.teamIds.length > 0 ? await getScopedScrimIds(scope.teamIds) : []
    // Flagged coaches also see the external-team scrims they uploaded
    const externalIds = scope.canUploadExternalScrims
      ? (
          await prisma.$queryRaw<Array<{ id: number }>>`
            SELECT id FROM scrim_scrims
            WHERE "externalTeamName" IS NOT NULL AND "creatorEmail" = ${scope.ownerKey}
          `
        ).map((r) => r.id)
      : []
    scopedScrimIds = [...new Set([...teamScrimIds, ...externalIds])]
    if (scopedScrimIds.length === 0) {
      if (personIdStr || playerName) return NextResponse.json({ error: 'No map stats found' }, { status: 404 })
      return NextResponse.json({ players: [] })
    }
  }
  // Managers and coaches can have a team without being listed on its playing roster.
  if (personId === scope.personId) {
    return getPlayerDetailByPerson(personId, range, { scopedScrimIds })
  }

  // For non-full-access users, restrict to teammates only (competitive integrity)
  let allowedPersonIds: Set<number> | null = null
  if (scope && !scope.isFullAccess && scope.teamIds.length > 0) {
    const rosterRows = await prisma.$queryRaw<Array<{ person_id: number }>>`
      SELECT DISTINCT tr.person_id
      FROM teams_roster tr
      WHERE tr."_parent_id" = ANY(${scope.teamIds}::int[])
    `
    allowedPersonIds = new Set(rosterRows.map(r => r.person_id))
  }

  if (personId !== null) {
    if (allowedPersonIds && !allowedPersonIds.has(personId)) {
      return NextResponse.json({ error: 'Access denied - you can only view stats for your teammates' }, { status: 403 })
    }
    return getPlayerDetailByPerson(personId, range, { scopedScrimIds })
  }

  if (playerName) {
    // First, try to resolve this name to a personId via the People collection
    // This handles when display name (e.g. "bion") differs from raw scrim name (e.g. "Elliena")
    const personLookup = await prisma.$queryRaw<Array<{ id: number }>>`
      SELECT id FROM people WHERE name = ${playerName} LIMIT 1
    `
    const matchedPersonId = personLookup?.[0]?.id ?? null
    if (matchedPersonId !== null) {
      // Teammate check
      if (allowedPersonIds && !allowedPersonIds.has(matchedPersonId)) {
        return NextResponse.json({ error: 'Access denied - you can only view stats for your teammates' }, { status: 403 })
      }
    }

    // A name match is not proof the Person owns the stat rows. Unlinked rows
    // keep personId NULL and are only reachable by raw player_name, so a
    // Person with no linked rows must fall through to the name lookup below.
    let personHasLinkedStats = false
    if (matchedPersonId !== null) {
      const linkedCheck = await prisma.$queryRaw<Array<{ has_stats: boolean }>>`
        SELECT EXISTS (
          SELECT 1 FROM scrim_player_stats WHERE "personId" = ${matchedPersonId}
        ) as has_stats
      `
      personHasLinkedStats = linkedCheck?.[0]?.has_stats === true
    }

    const target = resolvePlayerStatsTarget({
      playerName,
      personId: matchedPersonId,
      personHasLinkedStats,
    })
    if (target.kind === 'person') {
      return getPlayerDetailByPerson(target.personId, range, { scopedScrimIds })
    }

    // Fallback: try raw player_name match (for unlinked players)
    if (allowedPersonIds) {
      const personCheck = await prisma.$queryRaw<Array<{ personId: number | null }>>`
        SELECT DISTINCT "personId" FROM scrim_player_stats WHERE player_name = ${playerName} AND "personId" IS NOT NULL LIMIT 1
      `
      const pid = personCheck?.[0]?.personId
      if (pid && !allowedPersonIds.has(pid)) {
        return NextResponse.json({ error: 'Access denied - you can only view stats for your teammates' }, { status: 403 })
      }
    }
    return getPlayerDetail(playerName, range, scopedScrimIds)
  }

  return getPlayerList(range, scopedScrimIds, allowedPersonIds, scope.isFullAccess ? null : scope.teamIds)
}

// ── Player List ─────────────────────────────────────────

async function getPlayerList(range: string, scopedScrimIds: number[] | null = null, allowedPersonIds: Set<number> | null, teamIds: number[] | null) {
  // Scope before ranking. Selecting the latest maps globally hides players
  // whenever other teams upload more recently than they did.
  const filters = [Prisma.sql`TRUE`]
  if (scopedScrimIds) filters.push(Prisma.sql`ps."scrimId" = ANY(${scopedScrimIds}::int[])`)
  if (allowedPersonIds) filters.push(Prisma.sql`ps."personId" = ANY(${[...allowedPersonIds]}::int[])`)
  if (range === 'last30d') {
    const cutoff = new Date(Date.now() - 30 * 86400000)
    filters.push(Prisma.sql`ps."scrimId" IN (SELECT id FROM scrim_scrims WHERE date >= ${cutoff})`)
  }
  const limit = range === 'last20' ? 20 : range === 'last50' ? 50 : null
  const filter = Prisma.join(filters, ' AND ')
  const players = await prisma.$queryRaw<PlayerListRow[]>`
      WITH deduped AS (${finalStatsSql(filter)}),
      played AS (
        SELECT d."mapDataId", d."scrimId", d."personId", d.player_name, d.player_team,
          d.player_hero, d.hero_time_played, d.eliminations, d.deaths, d.final_blows,
          d.hero_damage_dealt, d.credited_healing, s.date,
          COALESCE('id:' || d."personId"::text, 'name:' || d.player_name) as merge_key,
          COALESCE(p.name, d.player_name) as display_name
        FROM deduped d
        JOIN scrim_scrims s ON s.id = d."scrimId"
        LEFT JOIN people p ON p.id = d."personId"
        WHERE (d.eliminations > 0 OR d.final_blows > 0 OR d.deaths > 0
          OR d.hero_damage_dealt > 0 OR d.credited_healing > 0)
          AND EXISTS (SELECT 1 FROM scrim_match_starts ms WHERE ms."mapDataId" = d."mapDataId")
      ),
      ranked AS (
        SELECT played.*, DENSE_RANK() OVER (PARTITION BY merge_key ORDER BY date DESC, "mapDataId" DESC) AS map_rank
        FROM played
      ),
      with_display AS (
        SELECT * FROM ranked ${limit ? Prisma.sql`WHERE map_rank <= ${limit}` : Prisma.empty}
      ),
      hero_times AS (
        SELECT merge_key, ${heroKeySql('h', 'player_hero')} as player_hero, SUM(hero_time_played) as played
        FROM with_display h GROUP BY merge_key, 2
      ),
      hero_ranks AS (
        SELECT merge_key, player_hero,
          ROW_NUMBER() OVER (PARTITION BY merge_key ORDER BY played DESC, player_hero) as rn
        FROM hero_times
      )
      SELECT
        wd.display_name,
        MAX(wd."personId")::int as person_id,
        MAX(wd."mapDataId") FILTER (WHERE wd.map_rank = 1) as latest_map,
        MAX(wd.player_team) FILTER (WHERE wd.map_rank = 1) as player_team,
        COUNT(DISTINCT wd."mapDataId")::int as maps_played,
        SUM(wd.eliminations)::int as total_elims,
        SUM(wd.deaths)::int as total_deaths,
        SUM(wd.hero_damage_dealt)::float as total_damage,
        SUM(wd.credited_healing)::float as total_healing,
        SUM(wd.final_blows)::int as total_fb,
        hr.player_hero as most_played_hero,
        STRING_AGG(DISTINCT wd.player_name, ', ') as aliases
      FROM with_display wd
      JOIN hero_ranks hr ON hr.merge_key = wd.merge_key AND hr.rn = 1
      GROUP BY wd.merge_key, wd.display_name, hr.player_hero
      ORDER BY maps_played DESC, wd.display_name
  `
  const latestTeams = await loadMapTeams(players.map(p => p.latest_map))
  // Group only by current roster memberships. For multiple memberships prefer
  // the latest side, then a stable team ID, independent of database row order.
  const personIds = players.flatMap(p => p.person_id ? [p.person_id] : [])
  const memberships = new Map<number, Array<{ teamId: number; teamName: string }>>()
  if (personIds.length && teamIds?.length !== 0) {
    const roster = await prisma.$queryRaw<Array<{ personId: number; teamId: number; teamName: string }>>`
      SELECT tr.person_id AS "personId", t.id AS "teamId", t.name AS "teamName"
      FROM teams_roster tr JOIN teams t ON t.id = tr."_parent_id"
      WHERE tr.person_id = ANY(${personIds}::int[])
        AND (${teamIds === null} OR t.id = ANY(${teamIds ?? []}::int[]))
      ORDER BY t.id
    `
    for (const row of roster) {
      const teams = memberships.get(row.personId) ?? []
      teams.push(row)
      memberships.set(row.personId, teams)
    }
  }

  return NextResponse.json({
    players: players.map((p) => {
      const teamInfo = latestTeams.get(p.latest_map)?.bySide.get(p.player_team)
      const teams = p.person_id ? memberships.get(p.person_id) : undefined
      const rosterTeam = teams?.find(t => t.teamId === teamInfo?.teamId) ?? teams?.[0]
      return {
        name: p.display_name,
        personId: p.person_id,
        team: teamInfo?.name ?? p.player_team,
        payloadTeamId: rosterTeam?.teamId ?? null,
        payloadTeamName: rosterTeam?.teamName ?? null,
        mapsPlayed: Number(p.maps_played),
        eliminations: Number(p.total_elims),
        deaths: Number(p.total_deaths),
        damage: round(Number(p.total_damage)),
        healing: round(Number(p.total_healing)),
        finalBlows: Number(p.total_fb),
        mostPlayedHero: p.most_played_hero,
        aliases: p.aliases ? p.aliases.split(', ') : [p.display_name],
      }
    }),
  })
}

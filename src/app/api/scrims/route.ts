import { loadMapScores } from '@/lib/scrim-analytics/map-scores'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { resolveOpponentName } from '@/lib/scrim-analytics/opponent'
import { buildSideLookup, resolveOurSide } from '@/lib/scrim-analytics/our-side'
import { getUserScope, externalScrimWhere, type UserScope } from '@/access/scrimScope'

type ScrimOwner = {
  creatorEmail: string
  payloadTeamId: number | null
  payloadTeamId2: number | null
  externalTeamName: string | null
}

function canDeleteScrim(scope: UserScope, scrim: ScrimOwner) {
  if (scope.isFullAccess) return true
  if (!scope.ownerKey || scope.ownerKey !== scrim.creatorEmail) return false
  if (scrim.externalTeamName != null) return scope.canUploadExternalScrims
  return [scrim.payloadTeamId, scrim.payloadTeamId2].some(id => id != null && scope.teamIds.includes(id))
}

function positiveId(value: string | null) {
  if (!value || !/^[1-9]\d*$/.test(value)) return null
  return Number(value) <= 2147483647 ? Number(value) : null
}

/**
 * GET /api/scrims
 * Returns paginated list of scrims with map counts, team name, and per-map scores.
 * Query params: ?page=1&limit=10&search=text&teamId=N
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const page = positiveId(url.searchParams.get('page')) ?? 1
  // limit=all returns every scrim (used by the grouped list view, which groups
  // by team across the whole set and must not split a team across pages).
  const limitParam = url.searchParams.get('limit') ?? '10'
  const fetchAll = limitParam === 'all'
  const limit = fetchAll ? null : Math.min(50, positiveId(limitParam) ?? 10)
  const search = url.searchParams.get('search')?.trim() || ''
  const teamIdStr = url.searchParams.get('teamId')
  const teamId = positiveId(teamIdStr)
  const externalTeam = url.searchParams.get('externalTeam')?.trim() || null
  const scrimIdParam = url.searchParams.get('scrimId')
  const scrimId = positiveId(scrimIdParam)

  // Get user scope for data filtering
  const scope = await getUserScope()
  if (!scope) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  if ((scrimIdParam !== null && !scrimId) || (teamIdStr !== null && !teamId) || (teamId && externalTeam)) {
    return NextResponse.json({ error: 'Invalid scrim or team filter' }, { status: 400 })
  }
  if (teamId && !scope.isFullAccess && !scope.teamIds.includes(teamId)) {
    return NextResponse.json({ error: 'Team outside your access' }, { status: 403 })
  }

  // Build where clause
  const where: Record<string, unknown> = {}
  if (search) {
    where.name = { contains: search, mode: 'insensitive' }
  }
  if (scrimId) {
    where.id = scrimId
  }

  // Team scoping: for non-full-access users, limit to their assigned teams
  // plus any external-team scrims they uploaded (flagged coaches).
  if (scope && !scope.isFullAccess) {
    const external = externalScrimWhere(scope)
    if (externalTeam) {
      // Explicit external-team filter
      if (!external) {
        return NextResponse.json({ scrims: [], pagination: { page, limit, total: 0, totalPages: 0 } })
      }
      Object.assign(where, external, { externalTeamName: externalTeam })
    } else {
      const or: Record<string, unknown>[] = []
      if (scope.teamIds.length > 0) {
        // If a specific (allowed) team is requested, narrow to it; else show all assigned.
        const ids =
          teamId
            ? [teamId]
            : scope.teamIds
        or.push({ payloadTeamId: { in: ids } }, { payloadTeamId2: { in: ids } })
      }
      if (external && !teamId) or.push(external)
      if (or.length === 0) {
        return NextResponse.json({ scrims: [], pagination: { page, limit, total: 0, totalPages: 0 } })
      }
      where.OR = or
    }
  } else if (externalTeam) {
    where.externalTeamName = externalTeam
  } else if (teamId) {
    // Admin/staff-manager explicit team filter
    where.OR = [
      { payloadTeamId: teamId },
      { payloadTeamId2: teamId },
    ]
  }

  const skip = fetchAll ? 0 : (page - 1) * limit!

  const [scrims, total] = await Promise.all([
    prisma.scrim.findMany({
      where,
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      skip: fetchAll ? undefined : skip,
      take: fetchAll ? undefined : limit!,
      include: {
        maps: {
          select: {
            id: true,
            name: true,
            mapData: {
              select: { id: true },
            },
          },
        },
        _count: { select: { maps: true } },
      },
    }),
    prisma.scrim.count({ where }),
  ])

  // Resolve Payload team names for all scrims that have a payloadTeamId or payloadTeamId2
  const teamIds = [...new Set([
    ...scrims.map(s => s.payloadTeamId).filter(Boolean),
    ...scrims.map(s => s.payloadTeamId2).filter(Boolean),
  ])] as number[]
  const teamNameMap = new Map<number, string>()
  if (teamIds.length > 0) {
    const teams = await prisma.$queryRaw<Array<{ id: number; name: string }>>`
      SELECT id, name FROM teams WHERE id = ANY(${teamIds}::int[])
    `
    for (const t of teams) {
      teamNameMap.set(t.id, t.name)
    }
  }

  // Get per-map opponent names + scores via match_start/match_end per mapData
  const allMapDataIds = scrims.flatMap(s => s.maps.map(m => m.mapData[0]?.id).filter(Boolean)) as number[]
  const mapInfoMap = await loadMapScores(allMapDataIds)
  let sideLookup = new Map<string, string>()
  if (allMapDataIds.length > 0) {
    // Build roster-based "our team" lookup per map: majority vote per
    // (map, linked team), so cross-rostered ringers can't flip the side, and
    // dual-team scrims can resolve via the second team when only its players
    // were mapped at upload.
    const sideRows = await prisma.$queryRaw<Array<{ mapDataId: number; teamId: number; side: string; players: number }>>`
      SELECT ps."mapDataId" as "mapDataId", tr."_parent_id" as "teamId", ps.player_team as side,
             COUNT(DISTINCT ps."personId")::int as players
      FROM scrim_player_stats ps
      JOIN scrim_map_data md ON md.id = ps."mapDataId"
      JOIN scrim_scrims s ON s.id = md."scrimId"
      JOIN teams_roster tr ON tr.person_id = ps."personId"
        AND (tr."_parent_id" = s."payloadTeamId" OR tr."_parent_id" = s."payloadTeamId2")
      WHERE ps."mapDataId" = ANY(${allMapDataIds}::int[])
        AND ps."personId" IS NOT NULL
      GROUP BY ps."mapDataId", tr."_parent_id", ps.player_team
    `
    sideLookup = buildSideLookup(sideRows)
  }

  return NextResponse.json({
    scrims: scrims.map((s) => {
      const teamName = s.payloadTeamId ? teamNameMap.get(s.payloadTeamId) ?? null : null
      const teamName2 = s.payloadTeamId2 ? teamNameMap.get(s.payloadTeamId2) ?? null : null
      const externalTeamName = s.externalTeamName ?? null

      return {
        id: s.id,
        name: s.name,
        date: s.date.toISOString(),
        createdAt: s.createdAt.toISOString(),
        creatorEmail: s.creatorEmail,
        canDelete: canDeleteScrim(scope, s),
        canRename: !s.payloadTeamId2 && (scope.isFullAccess || (s.payloadTeamId != null && scope.teamIds.includes(s.payloadTeamId))),
        teamName: teamName ?? externalTeamName,
        teamName2,
        payloadTeamId: s.payloadTeamId ?? null,
        payloadTeamId2: s.payloadTeamId2 ?? null,
        externalTeamName,
        opponentName: s.opponentName ?? null,
        mapCount: s._count.maps,
        maps: s.maps.map((m) => {
          const mapDataId = m.mapData[0]?.id ?? null
          const info = mapDataId ? mapInfoMap.get(mapDataId) : null

          // Determine opponent: the team that isn't ours
          let opponent: string | null = null
          let score: string | null = null
          let result: 'win' | 'loss' | 'draw' | null = null
          let estimated = false
          if (info) {
            // Roster-based lookup (majority vote, dual-team inversion) to
            // determine which raw side is the primary team's
            const resolvedSide = mapDataId && s.payloadTeamId != null
              ? resolveOurSide({
                  mapDataId,
                  viewTeamId: s.payloadTeamId,
                  otherTeamId: s.payloadTeamId2 ?? null,
                  sides: sideLookup,
                  rawTeam1: info.team1,
                  rawTeam2: info.team2,
                  uploaderSideRaw: s.ourSideRaw ?? null,
                  uploaderTeamId: s.payloadTeamId,
                })
              : null
            // External scrims have no roster to vote with - the uploader's
            // declared side is the only anchor.
            const uploaderSide =
              s.ourSideRaw && (s.ourSideRaw === info.team1 || s.ourSideRaw === info.team2)
                ? s.ourSideRaw
                : null
            const ourTeamRaw = resolvedSide ?? uploaderSide ?? info.team1
            opponent = resolveOpponentName({
              viewTeamId: null,
              payloadTeamId: s.payloadTeamId ?? null,
              payloadTeamId2: s.payloadTeamId2 ?? null,
              opponentName: s.opponentName ?? null,
              linkedTeamNames: teamNameMap,
              rawTeam1: info.team1,
              rawTeam2: info.team2,
              rawOurTeam: resolvedSide ?? uploaderSide,
            })

            const { team1Score: t1, team2Score: t2 } = info
            estimated = info.estimated
            if (t1 != null && t2 != null) {
              const ourScore = ourTeamRaw === info.team1 ? t1 : t2
              const theirScore = ourTeamRaw === info.team1 ? t2 : t1
              score = `${ourScore}-${theirScore}`
              if (ourScore > theirScore) result = 'win'
              else if (ourScore < theirScore) result = 'loss'
              else result = 'draw'
            }
          }

          return {
            id: m.id,
            name: m.name,
            mapDataId,
            opponent,
            score,
            result,
            estimated,
          }
        }),
      }
    }),
    pagination: {
      page: fetchAll ? 1 : page,
      limit: fetchAll ? total : limit!,
      total,
      totalPages: fetchAll ? 1 : Math.ceil(total / limit!),
    },
  })
}

/**
 * DELETE /api/scrims?id=N
 * Deletes a scrim and all related data (cascading).
 */
export async function DELETE(req: NextRequest) {
  const scope = await getUserScope()
  if (!scope) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const id = positiveId(req.nextUrl.searchParams.get('id'))
  if (!id) return NextResponse.json({ error: 'Invalid scrim ID' }, { status: 400 })

  try {
    const scrim = await prisma.scrim.findUnique({
      where: { id },
      select: { id: true, creatorEmail: true, payloadTeamId: true, payloadTeamId2: true, externalTeamName: true },
    })
    if (!scrim) return NextResponse.json({ error: 'Scrim not found' }, { status: 404 })
    if (!canDeleteScrim(scope, scrim)) {
      return NextResponse.json({ error: 'You do not have permission to delete this scrim.' }, { status: 403 })
    }
    // Recheck the ownership fields atomically in case the scrim was reassigned.
    const { count } = await prisma.scrim.deleteMany({ where: scrim })
    if (!count) return NextResponse.json({ error: 'The scrim changed. Refresh and try again.' }, { status: 409 })
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Could not delete scrim', error)
    return NextResponse.json({ error: 'Could not delete the scrim. Please try again.' }, { status: 500 })
  }
}

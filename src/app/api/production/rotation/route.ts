import { productionMatchFilter } from '@/utilities/productionEligibility'
import { scheduleDayStart } from '@/utilities/productionSchedulePost'
import { NextResponse } from 'next/server'
import { authenticateWithAccess, requireDepartment } from '@/utilities/apiAuth'
import { sql } from 'drizzle-orm'
import { broadcastPeers, buildRotation } from '@/utilities/broadcastRotation'

export async function GET() {
  const auth = await authenticateWithAccess()
  if (!auth.success) return auth.response
  const { access, payload } = auth.data
  const denied = requireDepartment(access, 'production', 'lead')
  if (denied) return denied
  const [teams, matches, pairs] = await Promise.all([
    payload.find({
      collection: 'teams',
      where: { active: { equals: true } },
      pagination: false,
      depth: 0,
      select: { name: true, region: true },
    }),
    payload.find({
      collection: 'matches',
      sort: ['date', 'id'],
      pagination: false,
      depth: 0,
      where: {
        and: [
          productionMatchFilter(scheduleDayStart()),
          { or: [
            { broadcastAiredAt: { exists: true } },
            { 'productionWorkflow.includeInSchedule': { equals: true } },
          ] },
        ],
      },
      select: {
        date: true,
        status: true,
        broadcastAiredAt: true,
        team: true,
        team1Type: true,
        team2Type: true,
        team1Internal: true,
        team2Internal: true,
        productionWorkflow: { includeInSchedule: true, isArchived: true, coverageStatus: true },
      },
    }),
    // Fetch just paired IDs, including the unstaffed side of a selected match.
    // Ambiguous rooms, different start times and manual records never qualify.
    payload.db.drizzle.execute(sql`
      SELECT array_agg(id ORDER BY id) AS match_ids,
             array_agg(team1_internal_id ORDER BY id) AS team_ids
      FROM matches
      WHERE synced_from_faceit AND status <> 'cancelled'
        AND COALESCE(NULLIF(faceit_match_id, ''), NULLIF(faceit_room_id, '')) IS NOT NULL
      GROUP BY COALESCE(NULLIF(faceit_match_id, ''), faceit_room_id), date
      HAVING count(*) = 2 AND count(DISTINCT team1_internal_id) = 2
        AND count(*) FILTER (WHERE team1_type = 'internal' AND team2_type = 'external') = 2
    `),
  ])
  const peers = broadcastPeers(pairs.rows as { match_ids: number[]; team_ids: number[] }[])
  const now = new Date()
  return NextResponse.json({
    teams: buildRotation(teams.docs, matches.docs, now, peers),
    peers,
    now: now.toISOString(),
  })
}

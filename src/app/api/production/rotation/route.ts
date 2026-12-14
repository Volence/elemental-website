import { NextResponse } from 'next/server'
import { authenticateWithAccess, requireDepartment } from '@/utilities/apiAuth'
import { buildRotation } from '@/utilities/broadcastRotation'

export async function GET() {
  const auth = await authenticateWithAccess()
  if (!auth.success) return auth.response
  const { access, payload } = auth.data
  const denied = requireDepartment(access, 'production', 'lead')
  if (denied) return denied
  const [teams, matches] = await Promise.all([
    payload.find({
      collection: 'teams',
      where: { active: { equals: true } },
      pagination: false,
      depth: 0,
      select: { name: true, region: true },
    }),
    payload.find({
      collection: 'matches',
      pagination: false,
      depth: 0,
      where: {
        or: [
          { broadcastAiredAt: { exists: true } },
          { 'productionWorkflow.includeInSchedule': { equals: true } },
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
  ])
  const now = new Date()
  return NextResponse.json({
    teams: buildRotation(teams.docs, matches.docs, now),
    now: now.toISOString(),
  })
}

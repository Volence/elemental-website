import { productionMatchFilter } from '@/utilities/productionEligibility'
import { NextResponse } from 'next/server'
import type { Match } from '@/payload-types'
import { authenticateWithAccess, requireDepartment } from '@/utilities/apiAuth'
import { mondayKey, nextBroadcastWeek, scheduleDayStart } from '@/utilities/productionSchedulePost'
import { roleIds, casterIds } from '@/utilities/productionCoverage'

export async function GET(request: Request) {
  const auth = await authenticateWithAccess()
  if (!auth.success) return auth.response
  const { access, user, payload } = auth.data
  const denied = requireDepartment(access, 'production')
  if (denied) return denied
  const lead = access.departments.production === 'lead'
  const week = new URL(request.url).searchParams.get('week') || mondayKey(new Date())
  const ref = new Date(week + 'T12:00:00Z')
  if (!Number.isFinite(ref.getTime()) || mondayKey(ref) !== week)
    return NextResponse.json({ message: 'Invalid broadcast week' }, { status: 400 })
  const { docs }: { docs: Match[] } = await payload.find({
    collection: 'matches',
    pagination: false,
    sort: ['date', 'id'],
    depth: 1,
    where: {
      and: [
        productionMatchFilter(scheduleDayStart()),
        { status: { not_equals: 'cancelled' } },
        {
          date: {
            greater_than_equal: scheduleDayStart(ref).toISOString(),
            less_than: nextBroadcastWeek(ref).toISOString(),
          },
        },
        ...(lead
          ? [
              {
                or: [
                  { 'productionWorkflow.includeInSchedule': { equals: true } },
                  { broadcastAiredAt: { exists: true } },
                ],
              },
            ]
          : [{ 'productionWorkflow.isArchived': { not_equals: true } }]),
      ],
    },
    populate: { people: { name: true }, teams: { name: true, logoFilename: true } },
    select: {
      title: true,
      isTournamentSlot: true,
      date: true,
      region: true,
      league: true,
      status: true,
      faceitLobby: true,
      broadcastAiredAt: true,
      team1Type: true,
      team1Internal: true,
      team1External: true,
      team2Type: true,
      team2Internal: true,
      team2External: true,
      team: true,
      opponent: true,
      productionWorkflow: {
        coverageStatus: true,
        includeInSchedule: true,
        assignedObservers: true,
        assignedProducers: true,
        assignedCasters: true,
        assignedDirectors: true,
        placeholderStaff: true,
        isArchived: true,
      },
    },
  })
  const now = new Date()
  const shifts = docs.filter((m) => {
    const pw = m.productionWorkflow ?? {}
    if (lead)
      return (
        !!m.broadcastAiredAt ||
        Date.parse(m.date) <= now.getTime() ||
        (!pw.isArchived && ['partial', 'full'].includes(pw.coverageStatus ?? ''))
      )
    return [
      ...roleIds(pw.assignedObservers),
      ...roleIds(pw.assignedDirectors),
      ...roleIds(pw.assignedProducers),
      ...casterIds(pw),
    ].includes(user.id)
  })
  return NextResponse.json({ shifts })
}

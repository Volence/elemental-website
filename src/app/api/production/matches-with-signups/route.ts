import { productionMatchFilter } from '@/utilities/productionEligibility'
import { NextResponse } from 'next/server'
import { authenticateWithAccess, requireDepartment } from '@/utilities/apiAuth'
import { scheduleDayStart } from '@/utilities/productionSchedulePost'

export async function GET() {
  try {
    const auth = await authenticateWithAccess()
    if (!auth.success) return auth.response
    const { payload, access } = auth.data
    const deptCheck = requireDepartment(access, 'production')
    if (deptCheck) return deptCheck

    // The signup view counts unique IDs and checks the current user's own availability.
    // Keep relationships at depth zero so repeated volunteers cost no extra people queries.
    const matches = await payload.find({
      collection: 'matches',
      where: {
        and: [
          productionMatchFilter(scheduleDayStart()),
          { date: { greater_than_equal: scheduleDayStart().toISOString() } },
          { 'productionWorkflow.isArchived': { not_equals: true } },
          { status: { equals: 'scheduled' } },
        ],
      },
      sort: 'date',
      pagination: false,
      depth: 0,
      select: {
        date: true,
        title: true,
        isTournamentSlot: true,
        productionWorkflow: {
          observerSignups: true, producerSignups: true, casterSignups: true,
          assignedObservers: true, assignedProducers: true, assignedDirectors: true, assignedCasters: true,
          includeInSchedule: true, dateChanged: true,
        },
      },
    })
    return NextResponse.json({ docs: matches.docs })
  } catch (error) {
    console.error('Error fetching matches with signups:', error)
    return NextResponse.json({ error: 'Failed to fetch matches' }, { status: 500 })
  }
}

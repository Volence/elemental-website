import { NextRequest, NextResponse } from 'next/server'
import { authenticateWithAccess, requireDepartment } from '@/utilities/apiAuth'
import { withProductionSlot, SlotConflict } from '@/utilities/productionSlotWrite'
import { computeCoverageStatus } from '@/utilities/productionCoverage'

/**
 * Tick or untick one match for the broadcast schedule, from the Schedule Builder.
 *
 * POST { matchId, include: boolean } -> the match with staff names for the preview.
 *
 * The builder used to PATCH the match with the workflow it loaded when the page opened, which
 * put every signup and assignment list back as it was then, and it reported success without
 * looking at the response. Here the match is read fresh under its lock and only the tick changes.
 * The update runs with the caller's access (production leads and staff).
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await authenticateWithAccess()
    if (!auth.success) return auth.response
    const { payload, user, access } = auth.data
    const denied = requireDepartment(access, 'production', 'lead')
    if (denied) return denied

    const body = await req.json().catch(() => ({}))
    const matchId = Number(body?.matchId)
    if (!Number.isInteger(matchId) || matchId <= 0 || typeof body?.include !== 'boolean') {
      return NextResponse.json({ message: 'Expected matchId and include' }, { status: 400 })
    }
    const include: boolean = body.include

    const doc = await withProductionSlot(payload, [matchId], body.slotTime, async (matches, req) => {
      const match = matches.find(m => m.id === matchId)!
      const pw = match.productionWorkflow || {}
      if (include && computeCoverageStatus(pw) === 'none') {
        throw new SlotConflict('This match no longer has assigned staff. Review Assignment before adding it.')
      }
      const data: Record<string, unknown> = { productionWorkflow: { ...pw, includeInSchedule: include } }
      // Ticking a tournament slot turns it into a confirmed match.
      if (include && match.isTournamentSlot) data.isTournamentSlot = false
      return payload.update({ collection: 'matches', id: matchId, data, req, user, overrideAccess: false, depth: 2 })
    })

    return NextResponse.json(doc)
  } catch (error: any) {
    const status = typeof error?.status === 'number' ? error.status : 500
    if (status >= 500) console.error('[production/schedule-include] error:', error)
    return NextResponse.json({ message: error?.message || 'Failed to update the schedule' }, { status })
  }
}

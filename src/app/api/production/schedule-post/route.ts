import { NextRequest, NextResponse } from 'next/server'
import { buildProductionSchedule, postProductionSchedule, ScheduleSelectionChanged } from '@/discord/services/productionSchedulePost'
import { postIsFromEarlierWeek } from '@/utilities/productionSchedulePost'
import { authenticateWithAccess, requireDepartment } from '@/utilities/apiAuth'

/**
 * Weekly broadcast schedule post.
 *
 * GET  -> preview text for both posts plus whether channels are configured
 *         and what is currently posted.
 * POST -> { mode: 'update' | 'new', matchIds: number[], week: string } sends or edits the Discord messages.
 *
 * Production leads (and staff, who read as lead everywhere) - the same people who see the
 * Schedule Builder tab.
 */

async function authorize(_request: NextRequest) {
  const auth = await authenticateWithAccess()
  if (!auth.success) return { ok: false as const, response: auth.response }
  const { payload, user, access } = auth.data
  const leadCheck = requireDepartment(access, 'production', 'lead')
  if (leadCheck) return { ok: false as const, response: leadCheck }
  return { ok: true as const, payload, user }
}

export async function GET(request: NextRequest): Promise<Response> {
  try {
    const authz = await authorize(request)
    if (!authz.ok) return authz.response
    const { payload } = authz
    const build = await buildProductionSchedule(payload, 'preview')
    const firstId = build.state.staffMessageIds[0] ?? build.state.publicMessageIds[0]
    return NextResponse.json({
      staff: build.posts.staff,
      public: build.posts.public,
      matchIds: build.posts.matchIds,
      channels: { staff: !!build.channels.staff, public: !!build.channels.public },
      posted: build.state.staffMessageIds.length > 0 || build.state.publicMessageIds.length > 0
        ? {
            at: build.state.postedAt,
            by: build.state.postedBy,
            matchIds: build.state.matchIds,
            fromEarlierWeek: !!firstId && postIsFromEarlierWeek(firstId),
          }
        : null,
    })
  } catch (error) {
    console.error('[production/schedule-post] GET error:', error)
    return NextResponse.json({ message: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const authz = await authorize(request)
    if (!authz.ok) return authz.response
    const { payload, user } = authz
    const body = await request.json().catch(() => ({}))
    const { mode, matchIds, week } = body ?? {}
    if (typeof week !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(week) ||
        (mode !== 'new' && mode !== 'update') || !Array.isArray(matchIds) || !matchIds.length ||
        matchIds.length > 100 || new Set(matchIds).size !== matchIds.length ||
        !matchIds.every(id => Number.isSafeInteger(id) && id > 0)) {
      return NextResponse.json({ message: 'Reload the builder and select matches before posting.' }, { status: 400 })
    }
    const result = await postProductionSchedule(payload, {
      mode, matchIds, week,
      postedBy: (user as any).name || (user as any).email || `User #${user.id}`,
    })
    payload.logger.info(
      `[production] Broadcast schedule ${result.updated ? 'updated' : 'posted'} (${result.matchCount} matches) by user ${user.id}`,
    )
    return NextResponse.json({ sent: true, ...result })
  } catch (error) {
    if (error instanceof ScheduleSelectionChanged) {
      return NextResponse.json({ message: error.message }, { status: 409 })
    }
    console.error('[production/schedule-post] POST error:', error)
    return NextResponse.json({ message: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 })
  }
}

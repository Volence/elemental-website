import { NextRequest, NextResponse } from 'next/server'
import { authenticateWithAccess, requireDepartment } from '@/utilities/apiAuth'
import { SlotConflict, withProductionSlot } from '@/utilities/productionSlotWrite'
import { relId, roleIds } from '@/utilities/productionCoverage'
import { withSignup, withoutSignup, type SignupRole } from '@/utilities/productionSignups'

const signupRoles: SignupRole[] = ['observer', 'producer', 'caster']

function matchIdsFrom(body: any): number[] {
  const raw: unknown[] = Array.isArray(body?.matchIds) ? body.matchIds : body?.matchId != null ? [body.matchId] : []
  if (raw.some(value => !['string', 'number'].includes(typeof value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1)) return []
  return [...new Set(raw.map(Number))]
}

async function changeAvailability(request: NextRequest, removing: boolean) {
  try {
    const auth = await authenticateWithAccess()
    if (!auth.success) return auth.response
    const { payload, user, access } = auth.data
    const denied = requireDepartment(access, 'production')
    if (denied) return denied

    const body = await request.json().catch(() => null)
    const ids = matchIdsFrom(body)
    const roles = body?.roles
    const selected = signupRoles.map(key => roles?.[key])
    if (!ids.length || (removing ? !signupRoles.includes(body.role) :
      !selected.includes(true) || selected.some(v => v !== undefined && typeof v !== 'boolean') ||
      (roles?.casterStyle != null && !['', 'play-by-play', 'color', 'both'].includes(roles.casterStyle)))) {
      return NextResponse.json({ error: 'Choose a time slot and valid roles.' }, { status: 400 })
    }

    const userId = Number(user.id)
    const removed: SignupRole[] = removing ? [body.role] : body.replaceRoles === true
      ? signupRoles.filter(role => !roles[role]) : []
    await withProductionSlot(payload, ids, body.slotTime, async (matches, req) => {
      for (const match of matches) {
        const pw = match.productionWorkflow || {}
        const assignedCaster = pw.assignedCasters?.find(c => relId(c.user) === userId)
        if ((removed.includes('observer') && roleIds(pw.assignedObservers).includes(userId)) ||
          (removed.includes('producer') && [...roleIds(pw.assignedProducers), ...roleIds(pw.assignedDirectors)].includes(userId)) ||
          (assignedCaster && (removed.includes('caster') || (!removing && roles.caster &&
            (roles.casterStyle || null) !== (pw.casterSignups?.find(c => relId(c.user) === userId)?.style || null))))) {
          throw new SlotConflict('A lead has assigned you to this role. Ask them to unassign you before changing it.')
        }
      }

      for (const match of matches) {
        const pw = match.productionWorkflow || {}
        let signup = withSignup(pw, userId, removing ? {} : roles)
        for (const role of removed) signup = withoutSignup(signup, userId, role)
        const casterSignups = signup.casterSignups.map(({ style, ...row }) => ({
          ...row,
          style: style === 'color' || style === 'play-by-play' || style === 'both' ? style : null,
        } as const))
        await payload.update({
          collection: 'matches', id: match.id, req, depth: 0,
          data: { productionWorkflow: { ...pw, ...signup, casterSignups } },
        })
      }
    })
    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof SlotConflict) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error('[staff-signup] Failed to save time slot', error)
    return NextResponse.json({ error: 'Could not save availability. Please try again.' }, { status: 500 })
  }
}

export const POST = (req: NextRequest) => changeAvailability(req, false)
export const DELETE = (req: NextRequest) => changeAvailability(req, true)

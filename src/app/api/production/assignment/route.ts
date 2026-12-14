import { NextRequest, NextResponse } from 'next/server'
import { authenticateWithAccess, requireDepartment } from '@/utilities/apiAuth'
import { SlotConflict, withProductionSlot } from '@/utilities/productionSlotWrite'
import { relId } from '@/utilities/productionCoverage'
import { slotSignups, withAssignment, withoutAssignment, type StaffRole } from '@/utilities/productionSignups'

const ROLES: StaffRole[] = ['observer', 'producer', 'director', 'caster']

export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateWithAccess()
    if (!auth.success) return auth.response
    const { payload, user, access } = auth.data
    const denied = requireDepartment(access, 'production', 'lead')
    if (denied) return denied
    const body = await request.json().catch(() => null)
    const matchId = Number(body?.matchId)
    const userId = Number(body?.userId)
    const role = body?.role as StaffRole
    const action = body?.action
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : ''
    const placeholderId = typeof body?.placeholderId === 'string' ? body.placeholderId : ''
    if (!Number.isSafeInteger(matchId) || matchId <= 0 ||
      (action !== 'remove-placeholder' && !ROLES.includes(role)) ||
      (action === 'remove-placeholder' ? !placeholderId : action === 'add-placeholder' ? !name :
        !['assign', 'unassign'].includes(action) || !Number.isSafeInteger(userId) || userId <= 0)) {
      return NextResponse.json({ message: 'Choose a match, staff member and role.' }, { status: 400 })
    }

    const doc = await withProductionSlot(payload, [matchId], body.slotTime, async (matches, req) => {
      const match = matches.find(m => m.id === matchId)!
      const pw = match.productionWorkflow || {}
      const current = pw.placeholderStaff ?? []
      if (action === 'add-placeholder' && current.some(p => p.role === role && p.name.trim().toLowerCase() === name.toLowerCase())) {
        throw new SlotConflict('This name is already listed for that role.')
      }
      if (action === 'assign') {
        // Volunteers may be stored on a sibling match if another match was added later.
        const signups = slotSignups(matches)
        const caster = signups.casters.find(c => relId(c.user) === userId)
        const available = role === 'caster' ? !!caster :
          (role === 'observer' ? signups.observers : signups.producers).some(person => relId(person) === userId)
        if (!available || (role === 'caster' && (caster?.style || null) !== (body.style || null))) {
          throw new SlotConflict('This volunteer changed their availability. Review the updated signups.')
        }
      }
      const change = action === 'add-placeholder' ? { placeholderStaff: [...current, { role, name }] } :
        action === 'remove-placeholder' ? { placeholderStaff: current.filter(p => p.id !== placeholderId) } :
        action === 'assign' ? withAssignment(pw, role, userId, body.style) : withoutAssignment(pw, role, userId)
      return payload.update({
        collection: 'matches', id: matchId, req, user, overrideAccess: false, depth: 2,
        data: { productionWorkflow: { ...pw, ...change } as typeof pw },
      })
    })
    return NextResponse.json(doc)
  } catch (error: any) {
    const status = typeof error?.status === 'number' ? error.status : 500
    if (status >= 500) console.error('[production/assignment] error:', error)
    return NextResponse.json({ message: error?.message || 'Failed to update assignment' }, { status })
  }
}

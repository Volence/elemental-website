// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { withScheduleAccess } from '@/actions/scheduleAccess'
import { POST, DELETE } from '@/app/api/production/staff-signup/route'
import { GET } from '@/app/api/production/matches-with-signups/route'

const auth = vi.hoisted(() => ({
  payload: { findByID: vi.fn(), update: vi.fn(), find: vi.fn() },
  access: { teamIds: new Set([1]), canManagePeople: false, departments: { production: 'none' } },
  user: { id: 12 },
}))
vi.mock('@/utilities/apiAuth', () => ({
  authenticateWithAccess: async () => ({ success: true, data: auth }),
  requireDepartment: (access: typeof auth.access) => access.departments.production === 'none'
    ? new Response(null, { status: 403 }) : undefined,
}))
const signup = (body: object) => new NextRequest('http://localhost/api/production/staff-signup', {
  method: 'POST', body: JSON.stringify(body),
})

beforeEach(() => {
  vi.clearAllMocks()
  auth.access.departments.production = 'none'
})

describe('schedule actions', () => {
  it('sends only for the team on the saved schedule', async () => {
    const send = vi.fn(async () => ({ success: true }))
    auth.payload.findByID.mockResolvedValueOnce({ team: 2 }).mockResolvedValueOnce({ team: 1 })
    expect((await withScheduleAccess(2, send)).success).toBe(false)
    expect(send).not.toHaveBeenCalled()
    expect((await withScheduleAccess(1, send)).success).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('checks department access on listing, signing up and withdrawing', async () => {
    expect((await GET()).status).toBe(403)
    expect((await POST(signup({ matchId: 1, roles: { observer: true } }))).status).toBe(403)
    expect((await DELETE(signup({ matchId: 1, role: 'observer' }))).status).toBe(403)
    expect(auth.payload.findByID).not.toHaveBeenCalled()
  })

  it('does not write a stale signup after a cancellation', async () => {
    auth.access.departments.production = 'member'
    auth.payload.findByID.mockResolvedValueOnce({ status: 'cancelled', date: '2099-01-01' })
    expect((await POST(signup({ matchId: 1, roles: { caster: true } }))).status).toBe(409)
    expect(auth.payload.update).not.toHaveBeenCalled()
  })

  it('rejects invalid roles and mixed invalid IDs without partial writes', async () => {
    auth.access.departments.production = 'member'
    for (const body of [{ matchIds: [1, null], roles: { observer: true } }, { matchId: 1, roles: { caster: 'false' } }]) {
      expect((await POST(signup(body))).status).toBe(400)
    }
    expect(auth.payload.update).not.toHaveBeenCalled()
  })
})

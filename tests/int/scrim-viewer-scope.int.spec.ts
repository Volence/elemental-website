import { NextRequest } from 'next/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { resolveAccess } from '@/access/resolve'
import { GET as dashboard } from '@/app/api/dashboard-summary/route'
import { GET as player } from '@/app/api/player-stats/route'

const { auth, findMany, scope, query, detail } = vi.hoisted(() => ({
  auth: vi.fn(),
  findMany: vi.fn(),
  scope: vi.fn(),
  query: vi.fn(),
  detail: vi.fn(),
}))
vi.mock('@/utilities/apiAuth', () => ({ authenticateWithAccess: auth }))
vi.mock('@/lib/prisma', () => ({ default: { scrim: { findMany }, $queryRaw: query } }))
vi.mock('@/access/scrimScope', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/access/scrimScope')>()),
  getUserScope: scope,
}))
vi.mock('@/app/api/player-stats/detail', () => ({ getPlayerDetailByPerson: detail }))

beforeEach(() => {
  vi.resetAllMocks()
  scope.mockResolvedValue({
    personId: 7,
    teamIds: [4],
    isFullAccess: false,
    canUploadExternalScrims: false,
  })
  query.mockResolvedValueOnce([{ id: 42 }]).mockResolvedValueOnce([{ person_id: 8 }])
  detail.mockResolvedValue(Response.json({}))
})

const stats = (personId: string) =>
  player(new NextRequest('http://localhost/api/player-stats?personId=' + personId))

it('keeps My Stats working for a coach outside the active roster within their team scope', async () => {
  expect((await stats('7')).status).toBe(200)
  expect(detail).toHaveBeenCalledWith(7, 'last20', { scopedScrimIds: [42] })
})
it('still blocks unrelated players', async () => {
  expect((await stats('9')).status).toBe(403)
  expect(detail).not.toHaveBeenCalled()
})
it.each(['8oops', '-2', '', 'garbage'])(
  'rejects malformed person ID "%s" before any lookup',
  async (id) => {
    expect((await stats(id)).status).toBe(400)
    expect(query).not.toHaveBeenCalled()
  },
)
it('allows only self for a viewer without scrim access', async () => {
  scope.mockResolvedValue({
    personId: 7,
    teamIds: [],
    isFullAccess: false,
    canUploadExternalScrims: false,
  })
  expect((await stats('7')).status).toBe(200)
  expect((await stats('8')).status).toBe(403)
  expect(detail).toHaveBeenCalledTimes(1)
})

const summary = async (teamIds: number[], external: boolean, discordId: string | null) => {
  const user = { id: 7, discordId, departments: { canUploadExternalScrims: external } }
  const access = { ...resolveAccess(user, []), teamIds: new Set(teamIds) }
  auth.mockResolvedValue({
    success: true,
    data: {
      user,
      access,
      payload: {
        find: async () => ({ docs: [] }),
        count: async () => ({ totalDocs: 0 }),
      },
    },
  })
  findMany.mockResolvedValue([
    { id: 11, name: 'Match', date: new Date(), maps: [{ mapData: [] }, { mapData: [{ id: 17 }] }] },
  ])
  return (await dashboard(new NextRequest('http://localhost/api/dashboard-summary'))).json()
}

it.each([[], [4]].map((teamIds) => ({ teamIds })))(
  'includes only owned external uploads alongside teams $teamIds',
  async ({ teamIds }) => {
    const result = await summary(teamIds, true, '123')
    expect(findMany).toHaveBeenCalledTimes(1)
    const filters = findMany.mock.calls[0][0].where.OR
    expect(filters).toContainEqual({
      externalTeamName: { not: null },
      creatorEmail: 'discord_123@elmt.placeholder',
    })
    if (teamIds.length) {
      expect(filters).toContainEqual({ payloadTeamId: { in: [4] } })
      expect(filters).toContainEqual({ payloadTeamId2: { in: [4] } })
    }
    expect(result.recentScrims[0].firstMapDataId).toBe(17)
  },
)
it('never matches unowned uploads when identity is missing', async () => {
  expect((await summary([], true, null)).recentScrims).toEqual([])
  expect(findMany).not.toHaveBeenCalled()
})
it('leaves the scrim card off for a self-only viewer', async () => {
  expect((await summary([], false, '123')).recentScrims).toBeNull()
  expect(findMany).not.toHaveBeenCalled()
})

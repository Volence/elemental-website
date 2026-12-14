// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { DELETE, GET } from '@/app/api/scrims/route'
import { getUserScope } from '@/access/scrimScope'
import prisma from '@/lib/prisma'

vi.mock('@/access/scrimScope', () => ({ getUserScope: vi.fn(), externalScrimWhere: () => null }))
vi.mock('@/lib/prisma', () => ({ default: { scrim: {
  delete: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn(), findMany: vi.fn(async () => []), count: vi.fn(async () => 0),
} } }))
const scope = { userId: 1, personId: 1, ownerKey: 'owner', teamIds: [2], isFullAccess: false, canUploadExternalScrims: true }
const record = { id: 6, creatorEmail: 'owner', payloadTeamId: 2, payloadTeamId2: null, externalTeamName: null }
const request = (query: string) => new NextRequest('http://localhost/api/scrims?' + query)
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getUserScope).mockResolvedValue(scope)
  vi.mocked(prisma.scrim.findUnique).mockResolvedValue(record as never)
  vi.mocked(prisma.scrim.deleteMany).mockResolvedValue({ count: 1 })
})
it('requires a session before deleting', async () => {
  vi.mocked(getUserScope).mockResolvedValue(null)
  expect((await DELETE(request('id=6'))).status).toBe(401)
  expect(prisma.scrim.delete).not.toHaveBeenCalled()
  expect(prisma.scrim.deleteMany).not.toHaveBeenCalled()
})
it.each([{ creatorEmail: 'other' }, { payloadTeamId: 3 }, { payloadTeamId: null }])('rejects deletion outside ownership and current scope %j', async change => {
  vi.mocked(prisma.scrim.findUnique).mockResolvedValue({ ...record, ...change } as never)
  expect((await DELETE(request('id=6'))).status).toBe(403)
  expect(prisma.scrim.deleteMany).not.toHaveBeenCalled()
})
it('permits current uploaders and full-access staff, checking the same record on write', async () => {
  expect((await DELETE(request('id=6'))).status).toBe(200)
  expect(prisma.scrim.deleteMany).toHaveBeenCalledWith({ where: expect.objectContaining({ id: 6, creatorEmail: 'owner', payloadTeamId: 2 }) })
  vi.mocked(prisma.scrim.findUnique).mockResolvedValue({ ...record, payloadTeamId: null, externalTeamName: 'Visitors' } as never)
  expect((await DELETE(request('id=6'))).status).toBe(200)
  vi.mocked(getUserScope).mockResolvedValue({ ...scope, ownerKey: null, isFullAccess: true })
  expect((await DELETE(request('id=6'))).status).toBe(200)
  vi.mocked(prisma.scrim.deleteMany).mockResolvedValue({ count: 0 })
  expect((await DELETE(request('id=6'))).ok).toBe(false)
})
it('rejects ambiguous record IDs and never substitutes another team for a requested team', async () => {
  expect((await DELETE(request('id=6a'))).status).toBe(400)
  expect((await GET(request('scrimId=bad'))).status).toBe(400)
  expect((await GET(request('teamId=3'))).status).toBe(403)
  expect(prisma.scrim.findMany).not.toHaveBeenCalled()
})

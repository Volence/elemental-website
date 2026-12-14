// @vitest-environment node
import { it, expect, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { GET as stats } from '@/app/api/scrim-stats/route'
import { GET as positions } from '@/app/api/scrim-positions/route'
import { PATCH as updateScore } from '@/app/api/scrim-score-override/route'

vi.mock('@/access/scrimScope', () => ({ getUserScope: async () => ({
  isFullAccess: false, teamIds: [7], ownerKey: 'test', canUploadExternalScrims: true,
}) }))
vi.mock('@/utilities/apiAuth', () => ({
  authenticateWithAccess: async () => ({ success: true, data: { access: { teamIds: new Set([7]) } } }),
  authError: (status: number, error: string) => NextResponse.json({ error }, { status }),
}))
vi.mock('@/lib/scrim-parser/utils', () => ({ groupKillsIntoFights: async () => [] }))
vi.mock('@/lib/prisma', () => ({ default: {
  scrimMatchStart: { findFirst: async () => null }, scrimKill: { findMany: async () => [] },
  scrim: { findUnique: async () => ({ payloadTeamId: 7 }), findFirst: async () => null },
  scrimMapData: { findUnique: async () => ({ scrimId: 1 }), update: vi.fn() },
} }))

it('checks map visibility before loading a tab or replay', async () => {
  const req = new NextRequest('http://localhost/api/test?mapId=4&tab=killfeed')
  for (const load of [stats, positions]) expect((await load(req)).status).toBe(403)
})

it('requires explicit null to clear an override', async () => {
  for (const score of [undefined, 0, '1.2 - 3', '1 - ']) {
    const res = await updateScore(new NextRequest('http://localhost/api/test', {
      method: 'PATCH', body: JSON.stringify({ mapDataId: 4, score }),
    }))
    expect(res.status).toBe(400)
  }
})

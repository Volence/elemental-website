// @vitest-environment node
import { describe, it, expect } from 'vitest'
import prisma from '@/lib/prisma'
import { parseScrimLog } from '@/lib/scrim-parser/parser'
import { createScrimFromParsedData } from '@/lib/scrim-parser/storage'

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000'

describe('GET /api/pug/profile/[id]/player-detail', () => {
  it('returns only PUG analytics for a player who also has a regular scrim', async () => {
    const [person] = await prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO people (name) VALUES ('PugScopeFixture') RETURNING id
    `
    const scrimIds: number[] = []
    try {
      for (const mapName of ['Ilios', 'Oasis']) {
        const fileContent = [
          `[00:00:00],match_start,0,${mapName},Control,Alpha,Bravo`,
          '[00:05:00],player_stat,300,1,Alpha,PugScopeFixture,Tracer,3,2,1,1000,0,900,0,0,0,500,0,0,0,1,1,0,0,0,0,0,0,5,50,40,30,2,100,80,20,0,0,0,80,120',
        ].join('\n')
        const { scrim } = await createScrimFromParsedData({
          name: 'Scope check', date: new Date(), payloadTeamId: null, creatorEmail: 'pug@example.test',
          playerMappings: { PugScopeFixture: person.id },
          maps: [{ fileContent, parsedData: parseScrimLog(fileContent) }],
        })
        scrimIds.push(scrim.id)
      }
      const lobby = -scrimIds[0]
      await prisma.scrim.update({ where: { id: scrimIds[0] }, data: { pugLobbyId: lobby } })
      const res = await fetch(`${BASE}/api/pug/profile/${person.id}/player-detail`)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.player?.personId).toBe(person.id)
      expect(body.maps).toMatchObject([{ pugLobbyId: lobby }])
      expect(body).toHaveProperty('heroPool')
      expect(body).toHaveProperty('finalBlowsByMethod')
    } finally {
      await prisma.scrim.deleteMany({ where: { id: { in: scrimIds } } })
      await prisma.$executeRaw`DELETE FROM people WHERE id = ${person.id}`
    }
  })
})

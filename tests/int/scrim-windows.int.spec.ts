// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { parseScrimLog } from '@/lib/scrim-parser/parser'
import { createScrimFromParsedData } from '@/lib/scrim-parser/storage'
import prisma from '@/lib/prisma'
import { GET as players } from '@/app/api/player-stats/route'
import { GET as teams } from '@/app/api/scrim-team-stats/route'
import { GET as scrims } from '@/app/api/scrims/route'

vi.mock('@/access/scrimScope', () => ({ getUserScope: async () => ({ isFullAccess: true, teamIds: [] }) }))
vi.mock('@/lib/scrim-parser/heroIcons', () => ({ loadHeroPortraits: async () => new Map(), heroNameToSlug: String }))
vi.mock('@/lib/scrim-parser/batch-stats', () => ({
  batchCalculateStats: async (ids: number[]) => new Map(ids.map(id => [id, { firstPickPercentage: id === swapped ? 100 : 0 }])),
}))

function map(player: string, n: number, swapped = false) {
  const stat = Array(39).fill(0)
  Object.assign(stat, { 0: 'player_stat', 1: 600, 2: 1, 3: 'Second', 4: player, 5: 'Ashe', 6: n, 38: 300 })
  const events = ['match_start,0,Numbani,Hybrid,First,Second', stat.join(','), 'match_end,600,1,2,1']
  if (swapped) events.push(stat.join(',').replace('Ashe', 'Tracer'))
  const fileContent = events.map(line => '[00:10:00],' + line).join('\n')
  return { fileContent, parsedData: parseScrimLog(fileContent) }
}

const ids: number[] = []
let swapped: number
const teamId = 98765234
const request = (query: string) => new NextRequest('http://localhost/api/test?' + query)
beforeAll(async () => {
  const result = await createScrimFromParsedData({
    name: 'Window fixture', creatorEmail: 'windows@example.test', payloadTeamId: teamId, ourSideRaw: 'Second',
    date: new Date('2025-03-01'), maps: [
      ...Array.from({ length: 21 }, (_, i) => map('WindowFixture', i + 1, i === 20)),
      map('WindowFixture', 0),
    ],
  })
  ids.push(result.scrim.id)
  swapped = result.maps[20].mapData.id
  await prisma.scrimMapData.update({ where: { id: swapped }, data: { score_override: '1 - 3' } })
  const later = await createScrimFromParsedData({
    name: 'Different team', creatorEmail: 'windows@example.test', payloadTeamId: teamId + 1, ourSideRaw: 'First', opponentName: 'Opposing team',
    date: new Date('2025-03-02'), maps: Array.from({ length: 20 }, () => map('WindowOther', 1)),
  })
  ids.push(later.scrim.id)
}, 30000)
afterAll(async () => { await prisma.scrim.deleteMany({ where: { id: { in: ids } } }) })

it('counts each player’s latest 20 played maps and keeps both heroes in a swap', async () => {
  const list = await (await players(request('range=last20'))).json()
  expect(list.players.find((p: { name: string }) => p.name === 'WindowFixture')).toMatchObject({ mapsPlayed: 20, eliminations: 251 })
})
it('uses the same order in the profile, excludes empty subs and counts one first-pick rate per map', async () => {
  const profile = await (await players(request('range=last20&player=WindowFixture'))).json()
  expect(profile.maps[0].mapDataId).toBe(swapped)
  expect(profile.player.mapsPlayed).toBe(20)
  expect(profile.career).toMatchObject({ eliminations: 251, avgFirstPickPct: 5 })
})
it('honors a manual score correction from the second side in all records', async () => {
  const list = await (await scrims(request('teamId=' + teamId))).json()
  expect(list.scrims[0].maps.find((m: { mapDataId: number }) => m.mapDataId === swapped)).toMatchObject({ score: '3-1', result: 'win' })
  const profile = await (await players(request('range=all&player=WindowFixture'))).json()
  const team = await (await teams(request('teamId=' + teamId + '&range=last20'))).json()
  expect.soft(team.record).toMatchObject({ wins: 1, losses: 19 })
  expect(profile.mapWinrates[0]).toMatchObject({ wins: 1, losses: 20 })
})

it('uses the latest map side for the player list and profile even when another scrim reuses its labels', async () => {
  const list = await (await players(request('range=all'))).json()
  expect(list.players.find((p: { name: string }) => p.name === 'WindowOther').team).toBe('Opposing team')
  const profile = await (await players(request('range=all&player=WindowOther'))).json()
  expect(profile.player).toMatchObject({ team: 'Opposing team', payloadTeamId: null })
})

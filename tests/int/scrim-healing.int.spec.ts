// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import prisma from '@/lib/prisma'
import { parseScrimLog } from '@/lib/scrim-parser/parser'
import { createScrimFromParsedData } from '@/lib/scrim-parser/storage'
import { getFinalRoundStats } from '@/lib/scrim-parser/data-access'
import { NextRequest } from 'next/server'

vi.mock('@/access/scrimScope', () => ({ getUserScope: async () => ({ isFullAccess: true, teamIds: [] }) }))
vi.mock('@/lib/scrim-parser/heroIcons', () => ({ loadHeroPortraits: async () => new Map(), heroNameToSlug: String }))

function summary(hero: string, time: number, healing = 0) {
  const row = Array(39).fill(0)
  Object.assign(row, {
    0: 'player_stat', 1: time, 2: time / 300, 3: 'HealingFixtureAlpha', 4: 'SupportTest', 5: hero,
    6: 5, 9: 4000, 11: 2200, 12: healing, 13: 799, 19: 4, 20: 3,
    27: 10, 28: 0.25, 32: 100, 33: 40, 37: 0.4, 38: 300,
  })
  return row.join(',')
}

const tick = (t: number, hero: string, total: number) =>
  `player_position,${t},HealingFixtureAlpha,SupportTest,${hero},1,2,3,40,1,1,0,1,0,1,300,${total}`
const lines = [
  'match_start,0,Numbani,Hybrid,HealingFixtureAlpha,Bravo',
  summary('Juno', 300),
  summary('Juno', 600),
  summary('Doctrine', 600),
  summary('Ana', 600, 700).replace('HealingFixtureAlpha,SupportTest', 'Bravo,Enemy'),
  'healing,10,HealingFixtureAlpha,SupportTest,Juno,HealingFixtureAlpha,Friend,Ashe,Primary Fire,75,False',
  'healing,20,HealingFixtureAlpha,SupportTest,Juno,HealingFixtureAlpha,Friend,Ashe,Primary Fire,25,False',
  'healing,25,HealingFixtureAlpha,SupportTest,Juno,HealingFixtureAlpha,Friend,Ashe,Primary Fire,250,True',
  'healing,27,HealingFixtureAlpha,Other,Juno,HealingFixtureAlpha,Friend,Ashe,Primary Fire,355,False',
  tick(1, 'Juno', 0), tick(250, 'Juno', 100),
  tick(301, 'Doctrine', 100), tick(420, 'Doctrine', 140), tick(580, 'Doctrine', 270),
]
let scrimId: number
let mapId: number
beforeAll(async () => {
  const maps = [lines, [
    'match_start,0,Dorado,Escort,HealingFixtureAlpha,Bravo',
    summary('Kiriko', 600), summary('Juno', 300, 1000), summary('Juno', 600, 2000),
    'healing,10,HealingFixtureAlpha,SupportTest,Juno,HealingFixtureAlpha,Friend,Ashe,Primary Fire,25,False',
  ], [
    'match_start,0,Havana,Escort,HealingFixtureAlpha,Bravo',
    summary('Wuyang', 600),
  ]].map(rows => {
    const fileContent = rows.map(line => '[00:10:00],' + line).join('\n')
    return { fileContent, parsedData: parseScrimLog(fileContent) }
  })
  const result = await createScrimFromParsedData({
    name: 'Healing regression', date: new Date(), payloadTeamId: null, creatorEmail: 'test@example.test', maps,
  })
  scrimId = result.scrim.id
  mapId = result.maps[0].mapData.id
})
afterAll(async () => {
  if (scrimId) await prisma.scrim.delete({ where: { id: scrimId } })
})

it('recovers hero healing without counting packs, other players or pre-swap totals', async () => {
  const rows = await getFinalRoundStats(mapId)
  expect(rows.find(r => r.player_hero === 'Juno')?.healing_dealt).toBe(100)
  expect(rows.find(r => r.player_hero === 'Doctrine')?.healing_dealt).toBe(170)
})

it('counts each cumulative summary once in the player profile, prioritizing nonzero summaries', async () => {
  const { GET } = await import('@/app/api/player-stats/route')
  const res = await GET(new NextRequest('http://localhost/api/player-stats?player=SupportTest'))
  const body = await res.json()
  expect(body.career.healing).toBe(2270)
  expect(body.heroPool.find((h: any) => h.hero === 'Juno')).toMatchObject({
    healingRecoveredMaps: 1, healingMissingMaps: 0, totalHealing: 2100, healingPer10: 2100, weaponAccuracy: 40, criticalHitAccuracy: 25,
    allDamagePer10: 8000, damagePer10: 4400, ultsEarnedPer10: 8, ultsPer10: 6,
  })
})

it('flags unsupported zeros and uses the same credited totals in the hero view', async () => {
  const player = await import('@/app/api/player-stats/route')
  const body = await (await player.GET(new NextRequest('http://localhost/api/player-stats?player=SupportTest'))).json()
  expect(body.heroPool.find((h: any) => h.hero === 'Wuyang')).toMatchObject({
    totalHealing: 0, healingMissingMaps: 1, healingRecoveredMaps: 0,
  })
  expect(body.heroPool.find((h: any) => h.hero === 'Kiriko')).toMatchObject({
    totalHealing: 0, healingMissingMaps: 0, healingRecoveredMaps: 0,
  })
  const heroes = await import('@/app/api/scrim-hero-stats/route')
  const detail = await (await heroes.GET(new NextRequest('http://localhost/api/scrim-hero-stats?hero=Juno&range=all'))).json()
  expect(detail.topPlayers.find((p: any) => p.name === 'SupportTest')).toMatchObject({ healingPer10: 2100 })
})

it('applies the chosen side to hero totals and details, including recent scrims', async () => {
  const { GET } = await import('@/app/api/scrim-hero-stats/route')
  const load = async (q: string) => (await GET(new NextRequest('http://localhost/api/scrim-hero-stats?' + q))).json()
  const list = await load('team=HealingFixtureAlpha&range=last10')
  expect(list.heroes.map((h: any) => h.hero)).not.toContain('Ana')
  expect(list.heroes.find((h: any) => h.hero === 'Juno')).toMatchObject({ totalHealing: 2100 })
  const detail = await load('team=HealingFixtureAlpha&hero=Juno&range=last10')
  expect(detail.teams).toEqual(list.teams)
  expect((await load('team=NoSuchFixtureTeam')).heroes).toEqual([])
})

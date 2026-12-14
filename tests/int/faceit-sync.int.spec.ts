import { GET as publicStandings } from '@/app/api/faceit/standings/[teamId]/route'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET as publicMatches } from '@/app/api/faceit/matches/[teamId]/route'

const { payload, notify, card, refresh } = vi.hoisted(() => ({
  payload: {
    find: vi.fn(),
    findByID: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    db: {
      beginTransaction: vi.fn(),
      commitTransaction: vi.fn(),
      rollbackTransaction: vi.fn(),
      sessions: { 1: { db: { execute: vi.fn() } } },
    },
  },
  notify: vi.fn(),
  card: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('payload', () => ({ getPayload: async () => payload }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/discord/services/matchRescheduleNotifier', () => ({ notifyMatchRescheduled: notify }))
vi.mock('@/discord/services/teamCards', () => ({ postOrUpdateTeamCard: card }))
vi.mock('@/discord/services/faceitUpdates', () => ({ updateFaceitChannel: refresh }))

import { syncTeamData, syncPlayoffs, syncAllTeams } from '@/utilities/faceitSync'

const league = {
  id: 9,
  championshipId: 'cup',
  leagueId: 'league',
  stageId: 'stage',
  seasonId: 'season',
  name: 'Season 12',
  division: 'Expert',
  region: 'NA',
  isActive: true,
}
const team = {
  id: 1,
  active: true,
  name: 'Blue',
  faceitEnabled: true,
  faceitTeamId: 'blue',
  region: 'NA',
  currentFaceitLeague: league,
  currentFaceitSeason: 40,
}
const season = {
  id: 40,
  team: 1,
  isActive: true,
  faceitLeague: 9,
  faceitTeamId: 'blue',
  seasonId: 'season',
  seasonName: league.name,
  division: league.division,
  region: league.region,
}
const standing = {
  premade_team_id: 'blue',
  name: 'Blue',
  won: 2,
  lost: 1,
  tied: 0,
  rank_start: 3,
  points: 6,
  matches: 3,
}
const game = {
  status: 'finished',
  factions: [
    { id: 'red', number: 1 },
    { id: 'blue', number: 2 },
  ],
  winner: 'blue',
  origin: { id: 'room', schedule: 1788825600, state: 'FINISHED' },
}
const date = '2026-09-08T00:00:00.000Z'
const existing = {
  id: 5,
  team: 1,
  team1Internal: 1,
  team2Type: 'external',
  team2External: 'Red',
  date,
  matchType: 'team-match',
  faceitMatchId: 'room',
  faceitSeasonId: 40,
  status: 'complete',
  score: { elmtScore: 3, opponentScore: 2 },
}
const http = vi.fn()
const response = (data: unknown, status = 200) => Response.json(data, { status })
const sync = () => syncTeamData(1, 'blue', 'cup', 'league', 'season', 'stage')
const writes = (collection: string) =>
  [...payload.create.mock.calls, ...payload.update.mock.calls]
    .map(([request]) => request)
    .filter((r) => r.collection === collection)
let games: any[], saved: any[], seasons: any[], table: any[], details: any
let fail: string
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('FACEIT_API_KEY', 'fixture')
  vi.stubGlobal('fetch', http)
  games = [game]
  saved = []
  seasons = [season]
  table = [standing, { ...standing, name: 'Red', premade_team_id: 'red' }]
  details = { results: { score: { faction1: 2, faction2: 3 } } }
  fail = ''
  http.mockImplementation(async (input: string) => {
    const url = new URL(input)
    if (fail && url.pathname.endsWith(fail)) return response({}, 503)
    const offset = Number(url.searchParams.get('offset'))
    if (url.pathname.endsWith('/standings'))
      return response({ payload: { standings: table.slice(offset, offset + 100) } })
    if (url.pathname.endsWith('/matches'))
      return response({ payload: { items: games.slice(offset, offset + 70) } })
    if (url.pathname.endsWith('/seasons/tree'))
      return response({
        payload: {
          regions: [
            {
              name: 'NA',
              divisions: [
                {
                  name: 'Expert',
                  stages: [
                    { id: 'po', name: 'Playoffs', conferences: [{ championship_id: 'playoffs' }] },
                  ],
                },
              ],
            },
          ],
        },
      })
    if (url.pathname.includes('/matches/')) return response(details)
    return response({}, 404)
  })
  payload.db.beginTransaction.mockResolvedValue(1)
  payload.db.sessions[1].db.execute.mockResolvedValue({ rows: [{ id: 1 }] })
  payload.findByID.mockImplementation(({ collection, id }) => {
    if (collection === 'teams') return team
    if (collection === 'faceit-leagues') return league
    if (collection === 'matches') return saved.find((m) => m.id === id)
    return seasons.find((s) => s.id === id)
  })
  payload.find.mockImplementation(({ collection, where }) => {
    if (collection === 'teams') return { docs: [team] }
    if (collection === 'faceit-seasons') return { docs: seasons }
    return {
      docs: saved.filter((m) =>
        !m.faceitMatchId
          ? !JSON.stringify(where).includes('faceitRoomId')
          : JSON.stringify(where).includes(m.faceitMatchId),
      ),
    }
  })
  payload.create.mockImplementation(({ collection, data }) => {
    const row = { ...data, id: 100 + saved.length }
    if (collection === 'matches') saved.push(row)
    if (collection === 'faceit-seasons') seasons.push(row)
    return row
  })
  payload.update.mockImplementation(({ collection, data, id }) => ({
    ...(collection === 'matches' ? saved.find((m) => m.id === id) : season),
    ...data,
    id,
  }))
  card.mockResolvedValue(null)
  notify.mockResolvedValue(undefined)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('FACEIT sync', () => {
  it.each(['/standings', '/matches'])(
    'does not date-stamp a failed %s fetch as fresh',
    async (endpoint) => {
      fail = endpoint
      expect((await sync()).success).toBe(false)
      expect(payload.update).not.toHaveBeenCalled()
    },
  )
  it('uses the saved league and refuses stale browser IDs', async () => {
    expect((await syncTeamData(1, 'blue', 'old', 'league', 'season', 'old-stage')).success).toBe(
      false,
    )
    expect(http).not.toHaveBeenCalled()
  })
  it('normalizes timestamps, respects faction numbers and skips unnecessary profile calls', async () => {
    expect((await sync()).success).toBe(true)
    expect(writes('matches')[0].data).toMatchObject({
      date,
      opponent: 'Red',
      score: existing.score,
    })
    expect(http.mock.calls.some(([url]) => url.includes('/teams/'))).toBe(false)
  })
  it('does not manufacture a loss if neither a winner nor map scores are available', async () => {
    games = [{ ...game, winner: undefined }]
    details = {}
    await sync()
    expect(writes('matches')[0].data.score).toBeUndefined()
  })
  it('keeps saved scores and known names through partial detail failures', async () => {
    saved = [existing]
    table = [standing]
    details = { results: { score: { faction1: 1 } } }
    await sync()
    const changes = writes('matches')[0]?.data
    expect(changes?.score ?? existing.score).toEqual(existing.score)
    expect(changes?.team2External ?? 'Red').toBe('Red')
  })
  it('never adopts an unrelated nearby show match', async () => {
    saved = [
      { ...existing, matchType: 'show-match', faceitMatchId: null, team2External: 'Someone else' },
    ]
    expect((await sync()).matchesCreated).toBe(1)
    expect(payload.update.mock.calls.some(([r]) => r.collection === 'matches')).toBe(false)
  })
  it('keeps an internal opponent and historical staffing when a finished game has a corrected date', async () => {
    saved = [
      {
        ...existing,
        date: '2026-09-08T01:00:00Z',
        team2Type: 'internal',
        team2Internal: 7,
        productionWorkflow: { assignedProducers: [8] },
      },
    ]
    await sync()
    const data = writes('matches')[0].data
    expect(data.team2Type ?? 'internal').toBe('internal')
    expect(data.productionWorkflow).toBeUndefined()
    expect(notify).not.toHaveBeenCalled()
  })
  it('reads all pages and counts distinct standings and rooms', async () => {
    table.unshift(
      ...Array.from({ length: 100 }, (_, i) => ({ ...standing, premade_team_id: String(i) })),
    )
    games = Array.from({ length: 71 }, (_, i) => ({
      ...game,
      status: 'created',
      origin: { ...game.origin, id: 'game-' + i },
    }))
    expect((await sync()).matchesCreated).toBe(71)
    expect(writes('faceit-seasons')[0].data.standings.totalTeams).toBe(102)
  })
  it('does not reset existing playoff standings when the feed is empty', async () => {
    seasons = [{ ...season, inPlayoffs: true, playoffStandings: { wins: 3, losses: 1 } }]
    games = []
    await syncPlayoffs()
    expect(writes('faceit-seasons')).toHaveLength(0)
  })
  it('does not treat a failed playoff query as an empty bracket', async () => {
    fail = '/matches'
    expect((await syncPlayoffs()).success).toBe(false)
    expect(payload.update).not.toHaveBeenCalled()
  })
  it('can initialize a missing season during bulk sync', async () => {
    seasons = []
    const [result] = await syncAllTeams()
    expect(result.success).toBe(true)
    expect(writes('faceit-seasons')[0].data.faceitLeague).toBe(league.id)
  })
})

describe('FACEIT schedule changes', () => {
  beforeEach(() => {
    saved = [
      {
        ...existing,
        status: 'scheduled',
        score: null,
        date: '2026-09-10T00:00:00Z',
        productionWorkflow: { assignedDirectors: [7], casterSignups: [{ user: 7 }, { user: 8 }] },
      },
    ]
    games = [{ ...game, status: 'created' }]
  })
  it('clears moved slots once and notifies each affected person after commit', async () => {
    expect((await sync()).success).toBe(true)
    expect(writes('matches')[0].data.productionWorkflow).toMatchObject({
      assignedDirectors: [],
      casterSignups: [],
    })
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ affectedStaffIds: [7, 8], newDate: date }),
    )
    expect(notify.mock.invocationCallOrder[0]).toBeGreaterThan(
      payload.db.commitTransaction.mock.invocationCallOrder[0],
    )
  })
  it('never sends notices or refreshes cards after a failed save', async () => {
    payload.update.mockImplementation(({ collection }) => {
      if (collection === 'matches') throw new Error('Save failed')
      return season
    })
    expect((await sync()).success).toBe(false)
    expect(payload.db.rollbackTransaction).toHaveBeenCalledWith(1)
    expect(notify).not.toHaveBeenCalled()
    expect(card).not.toHaveBeenCalled()
  })
  it('does not use a different active season or overwrite a finalized archive', async () => {
    seasons = [
      { ...season, faceitLeague: 10 },
      { ...season, id: 99, archivedAt: date, isActive: false },
    ]
    expect((await sync()).success).toBe(false)
    expect(payload.update).not.toHaveBeenCalled()
  })
})

describe('public FACEIT matches', () => {
  const request = (query = '') =>
    publicMatches(new Request('http://localhost/api/faceit/matches/1' + query), {
      params: Promise.resolve({ teamId: '1' }),
    })
  it('rejects another team’s archived season and malformed IDs', async () => {
    seasons = [{ ...season, team: 2, isActive: false, archivedMatches: [{ opponent: 'Private' }] }]
    expect((await request('?season=40')).status).toBe(404)
    expect((await request('?season=40x')).status).toBe(400)
  })
  it('keeps playoffs visible after the regular season closes', async () => {
    seasons = [
      { ...season, isActive: false, inPlayoffs: true, archivedMatches: [{ opponent: 'Old' }] },
    ]
    payload.find.mockImplementation(({ collection, where }) => {
      if (collection === 'faceit-seasons') return { docs: seasons }
      const scheduled = JSON.stringify(where).includes('scheduled')
      return {
        docs: scheduled
          ? []
          : [{ ...existing, isPlayoff: true, score: { elmtScore: 2, opponentScore: 2 } }],
      }
    })
    const result = await (await request()).json()
    expect(result.results[0]).toMatchObject({ result: 'draw', isPlayoff: true })
  })
})

it('leaves standings untouched when only fixtures are published', async () => {
  table = []
  const result = await sync()
  expect(result.success).toBe(false)
  expect(result.matchesCreated).toBe(1)
  expect(writes('faceit-seasons')[0].data).not.toHaveProperty('lastSynced')
  expect(writes('faceit-seasons')[0].data).not.toHaveProperty('standings')
})
it('keeps a trusted score when the detail response contradicts the winner', async () => {
  saved = [existing]
  details = { results: { score: { faction1: 3, faction2: 0 } } }
  await sync()
  expect(writes('matches')[0]?.data.score).toBeUndefined()
})
it('rejects an upstream that repeats the same standings page', async () => {
  table = Array.from({ length: 100 }, (_, i) => ({ ...standing, premade_team_id: String(i) }))
  table.push(...table)
  expect((await sync()).error).toMatch(/Repeated/)
  expect(payload.update).not.toHaveBeenCalled()
})

it('reports unpublished tables separately from failures for upcoming fixtures', async () => {
  games = [
    {
      ...game,
      status: 'scheduled',
      winner: undefined,
      origin: { id: 'new', schedule: Math.floor(Date.now() / 1000) + 86400 },
    },
  ]
  table = []
  expect(await sync()).toMatchObject({
    success: true,
    standingsPending: true,
    seasonUpdated: false,
    matchesCreated: 1,
  })
  expect(writes('faceit-seasons')[0].data).not.toHaveProperty('lastSynced')
})

it('stores the end of a shared ranking and leaves unplayed teams unranked', async () => {
  table = [{ ...standing, rank_start: 1, rank_end: 2 }, table[1]]
  await sync()
  expect(writes('faceit-seasons')[0].data.standings).toMatchObject({ currentRank: 1, rankEnd: 2 })
  table = [{ ...standing, won: 0, lost: 0, matches: 0, rank_start: 1, rank_end: 2 }, table[1]]
  await sync()
  expect(writes('faceit-seasons').at(-1).data.standings).toMatchObject({
    currentRank: null,
    rankEnd: null,
  })
})

it('keeps the previous playoffs in history and out of current results and syncs', async () => {
  seasons = [
    season,
    {
      ...season,
      id: 39,
      seasonName: 'Season 11',
      seasonId: 'old',
      isActive: false,
      inPlayoffs: true,
    },
  ]
  const params = Promise.resolve({ teamId: '1' })
  const req = new Request('http://localhost/')
  const result = await (await publicStandings(req, { params })).json()
  expect(result.currentSeason.season).toBe('Season 12')
  expect(result.playoff).toBeNull()
  expect(result.historicalSeasons.map((s: { season: string }) => s.season)).toEqual(['Season 11'])
  await publicMatches(req, { params })
  const queries = payload.find.mock.calls.filter(([q]) => q.collection === 'matches')
  expect(queries.length).toBeGreaterThan(0)
  for (const [q] of queries) {
    expect(q.where.and).toContainEqual({ faceitSeasonId: { equals: season.id } })
  }
  expect((await syncPlayoffs()).teamsChecked).toBe(1)
})

it('reports a failed Discord refresh separately from the standings fetch', async () => {
  refresh.mockRejectedValueOnce(new Error('Read Message History missing'))
  expect(await syncPlayoffs()).toMatchObject({
    success: false,
    error: expect.stringContaining('Discord'),
  })
})

it('does not revive an old playoff bracket after a newer season closes', async () => {
  seasons = [
    { ...season, isActive: false },
    { ...season, id: 39, isActive: false, inPlayoffs: true },
  ]
  const result = await (
    await publicStandings(new Request('http://localhost/'), {
      params: Promise.resolve({ teamId: '1' }),
    })
  ).json()
  expect(result.currentSeason).toBeNull()
  expect(result.playoff).toBeNull()
  expect(result.historicalSeasons).toHaveLength(2)
})

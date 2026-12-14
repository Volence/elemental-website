import { describe, it, expect, vi } from 'vitest'
import { buildArchivedMatches, finalizeLeague } from '@/utilities/faceitFinalize'

const ME = 'ft-me'
const matches = [
  { factions: [{ id: ME, number: 1 }, { id: 'ft-a', number: 2 }], status: 'finished', winner: ME, origin: { id: 'm1', state: 'x', schedule: 1788825600 } },
  { factions: [{ id: ME, number: 1 }, { id: 'ft-b', number: 2 }], status: 'finished', winner: 'ft-b', origin: { id: 'm2', state: 'x', schedule: 1788825600000 } },
  { factions: [{ id: ME, number: 1 }], status: 'created', origin: { id: 'm3', state: 'x', schedule: 1788825600 } },
  { factions: [{ id: ME, number: 1 }, { id: 'ft-a', number: 2 }], status: 'finished', winner: ME, origin: { id: 'm1', state: 'x', schedule: 1788825600 } },
] as any

describe('buildArchivedMatches', () => {
  const names = new Map([['ft-a', 'Alpha']])
  const out = buildArchivedMatches(matches, ME, names)

  it('records win, loss and pending with opponent names from standings', () => {
    expect(out.map((m) => [m.opponent, m.result])).toEqual([['Alpha', 'win'], ['BYE', 'loss'], ['BYE', 'pending']])
  })

  it('accepts schedules in seconds or milliseconds', () => {
    expect(out[0].matchDate).toBe('2026-09-08T00:00:00.000Z')
    expect(out[1].matchDate).toBe('2026-09-08T00:00:00.000Z')
  })

  it('de-duplicates by FACEIT match id', () => {
    expect(out.filter((m) => m.faceitMatchId === 'm1').length).toBe(1)
  })
})


it('does not turn a missing winner into a loss or use today for a missing date', () => {
  const unresolved = { ...matches[0], winner: null }
  const rows = buildArchivedMatches([unresolved, { ...unresolved, origin: { id: 'invalid' } }], ME, new Map())
  expect(rows.map(row => row.result)).toEqual(['pending'])
})

it('leaves a league active when one team cannot be archived', async () => {
  const payload = { find: async () => ({ docs: [{ id: 7, faceitTeamId: ME }] }), update: vi.fn() }
  const result = await finalizeLeague(payload as any, { id: 8, name: 'Test', championshipId: 'cup' }, {
    fetchMatches: async () => { throw new Error('Unavailable') },
    fetchStandingsTeamNames: vi.fn(), fetchTeamName: vi.fn(),
  })
  expect(result.errors[0]).toContain('Unavailable')
  expect(payload.update).not.toHaveBeenCalled()
})

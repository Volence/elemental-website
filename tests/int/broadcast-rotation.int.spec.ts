import { expect, it } from 'vitest'
import {
  buildRotation,
  broadcastPeers,
  daysSince,
  internalTeams,
  rotationStatus,
  type Broadcast,
} from '@/utilities/broadcastRotation'

const now = new Date('2026-12-14T15:00:00Z')
const teams = [
  { id: 1, name: 'ELMT' },
  { id: 2, name: 'Lunar' },
  { id: 3, name: 'Tempest' },
]
const match: Broadcast = {
  id: 1,
  date: '2026-12-15T01:30:00Z',
  status: 'scheduled',
  team1Type: 'internal',
  team1Internal: { id: 1 },
  team2Type: 'internal',
  team2Internal: 2,
  productionWorkflow: { includeInSchedule: true, coverageStatus: 'full' },
}
it('records plans for both sides without changing either last air date', () => {
  const history = {
    ...match,
    id: 2,
    date: '2026-10-02T16:00:00Z',
    broadcastAiredAt: '2026-10-02T16:00:00Z',
    team2Internal: null,
  }
  const list = buildRotation(teams, [match, history], now)
  expect(list.find((t) => t.id === 1)).toMatchObject({
    lastAired: history.date,
    total: 1,
    planned: [{ id: 1, date: match.date }],
  })
  const lunar = list.find((t) => t.id === 2)!
  expect(lunar.planned).toHaveLength(1)
  expect(rotationStatus(lunar, now)).toBe('Never')
  expect(
    rotationStatus(
      list.find((t) => t.id === 1)!,
      now,
    ),
  ).toBe('Due')
})
it('distinguishes unverified history and ignores cancellations and ineligible plans', () => {
  const old = { ...match, date: '2026-12-01T14:30:00Z' }
  const rows = buildRotation(
    teams,
    [
      old,
      { ...old, status: 'cancelled', broadcastAiredAt: old.date },
      { ...match, productionWorkflow: { includeInSchedule: true, coverageStatus: 'none' } },
    ],
    now,
  )
  expect(rows.map((row) => rotationStatus(row, now))).toEqual(['Never', 'Unverified', 'Unverified'])
  expect(rows.flatMap((row) => row.planned)).toEqual([])
  expect(
    buildRotation(teams, [{ ...old, broadcastAiredAt: old.date }], now).filter(
      (t) => t.total === 1,
    ),
  ).toHaveLength(2)
})
it('uses IDs, supports legacy matches and excludes stale relations on external sides', () => {
  expect(internalTeams({ ...match, team: 3, team2Internal: 1 })).toEqual([1])
  expect(internalTeams({ ...match, team1Type: 'external', team: 3 })).toEqual([2])
  expect(internalTeams({ ...match, team1Internal: null, team: 3, team2Type: 'external' })).toEqual([
    3,
  ])
})
it('uses Eastern calendar days even on daylight saving weekends', () => {
  expect(daysSince('2026-03-08T04:59:00Z', new Date('2026-03-09T04:00:00Z'))).toBe(2)
  for (const [days, status] of [
    [14, 'Recent'],
    [15, 'Aging'],
    [30, 'Aging'],
    [31, 'Due'],
  ] as const) {
    const aired = new Date(now.getTime() - days * 86400000).toISOString()
    const team = buildRotation(
      teams,
      [{ ...match, date: aired, broadcastAiredAt: aired }],
      now,
    ).find((t) => t.id === 1)!
    expect(rotationStatus(team, now)).toBe(status)
  }
})

it('gives both FACEIT teams credit for the selected side without selecting its mirror', () => {
  const peers = broadcastPeers([{ match_ids: [2127, 2137], team_ids: [1, 2] }])
  const home: Broadcast = {
    ...match,
    id: 2127,
    team2Type: 'external',
    team2External: 'ELMT Lunar',
    team2Internal: null,
  }
  const away: Broadcast = {
    ...home,
    id: 2137,
    team1Internal: 2,
    team2External: 'ELMT',
    productionWorkflow: { includeInSchedule: false },
  }
  expect(internalTeams(home, peers)).toEqual([1, 2])
  expect(internalTeams(away, peers)).toEqual([2, 1])
  expect(internalTeams({ ...home, id: 3 }, peers)).toEqual([1])
  const plans = buildRotation(teams, [home], now, peers)
  for (const id of [1, 2]) {
    expect(plans.find((t) => t.id === id)?.planned).toEqual([{ id: 2127, date: home.date }])
  }
  expect(away.productionWorkflow?.includeInSchedule).toBe(false)
  const later = new Date('2026-12-16T17:00:00Z')
  const unconfirmed = buildRotation(teams, [home], later, peers)
  expect(unconfirmed.filter((t) => rotationStatus(t, later) === 'Unverified')).toHaveLength(2)
  for (const side of [home, away]) {
    const recorded = buildRotation(teams, [{ ...side, broadcastAiredAt: side.date }], later, peers)
    expect(
      recorded
        .filter((t) => t.total === 1)
        .map((t) => t.id)
        .sort(),
    ).toEqual([1, 2])
  }
})

it('counts one booking and one broadcast even when both FACEIT rows are marked', () => {
  const peers = broadcastPeers([{ match_ids: [10, 11], team_ids: [1, 2] }])
  const sides = [1, 2].map((id): Broadcast => ({
    ...match,
    id: id + 9,
    team1Internal: id,
    team2Type: 'external',
    team2Internal: null,
  }))
  const booked = buildRotation(teams, sides, now, peers)
  expect(booked.flatMap((t) => t.planned).map((m) => m.id)).toEqual([10, 10])
  const aired = buildRotation(
    teams,
    sides.map((s) => ({ ...s, broadcastAiredAt: s.date })),
    new Date('2026-12-20T00:00:00Z'),
    peers,
  )
  expect(aired.map((t) => t.total).sort()).toEqual([0, 1, 1])
})

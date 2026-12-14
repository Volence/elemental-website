import { expect, it } from 'vitest'
import {
  buildRotation,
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

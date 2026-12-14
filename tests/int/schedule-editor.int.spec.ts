import { describe, expect, it } from 'vitest'
import { normalizeCalendarToVoteData } from '@/components/ScheduleEditor/normalizeCalendarData'

describe('availability by time block', () => {
  it('keeps tentative responses distinct from confirmed availability and missing votes', () => {
    const [day] = normalizeCalendarToVoteData([{
      discordId: '42', discordUsername: 'Moss', respondedAt: '2026-12-13T01:00:00Z',
      selections: { '2026-12-14': { '16:00': 'maybe', '18:00': 'available' } },
    }], '2026-12-14T00:00:00Z', '2026-12-14T00:00:00Z',
    ['16:00', '18:00', '20:00'].map(startTime => ({ startTime, label: startTime })))
    expect(day.voterCount).toBe(1)
    expect(day.timeSlots?.map(slot => slot.voters[0]?.status)).toEqual(['maybe', 'available', undefined])
  })
})

it('uses the calendar date across the international date line', () => {
  const original = process.env.TZ
  try {
    process.env.TZ = 'Pacific/Auckland'
    const [day] = normalizeCalendarToVoteData([{
      discordId: '23', discordUsername: 'Caster', respondedAt: '2026-12-01T00:00:00Z',
      selections: { '2026-12-14': { '18:00': 'available' } },
    }], '2026-12-14', '2026-12-14')
    expect(day).toMatchObject({ date: 'Monday December 14th', voterCount: 1 })
  } finally {
    if (original === undefined) delete process.env.TZ
    else process.env.TZ = original
  }
})

it('retains minutes and rolls over midnight when old calendars lack slot labels', () => {
  const [day] = normalizeCalendarToVoteData([{
    discordId: '17', discordUsername: 'Support', respondedAt: '2026-12-13T01:00:00Z',
    selections: { '2026-12-14': { '23:30': 'available' } },
  }], '2026-12-14', '2026-12-14')
  expect(day.timeSlots?.[0]).toMatchObject({ time: '11:30 PM-1:30 AM', startTime: '23:30' })
})

it('keeps an absent starter out of suggestions and restores votes after cancellation', async () => {
  const { availableResponses } = await import('@/components/scheduling/availability')
  const { suggestLineup } = await import('@/components/scheduling/AutoLineup')
  const votes = ['starter', 'sub'].map(discordId => ({
    discordId, selections: { '2026-12-14': { '18:00': 'available' }, '2026-12-15': { '18:00': 'available' } },
  }))
  const filtered = availableResponses(votes, [{
    discordId: 'starter', type: 'absence', startDate: '2026-12-14T00:00:00.000Z', endDate: '2026-12-14T00:00:00.000Z',
  }])
  const lineup = (entries: typeof filtered) => suggestLineup(
    ['2026-12-14', '2026-12-15'].map(date => ({ date, isoDate: date, enabled: true,
      blocks: [{ id: 'a', time: '18:00', slots: [{ role: 'Tank', playerId: null }] }],
    })),
    [{ person: { id: 1, name: 'Starter', discordId: 'starter' }, role: 'tank' }],
    [{ person: { id: 2, name: 'Cover', discordId: 'sub' }, role: 'tank' }], entries,
  ).map(day => day.blocks[0].slots[0].playerId)
  expect(lineup(filtered)).toEqual(['2','1'])
  expect(lineup(availableResponses(votes, []))).toEqual(['1','1'])
})

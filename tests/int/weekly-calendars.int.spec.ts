import { describe, it, expect } from 'vitest'
import {
  weekBounds,
  calendarDateKeys,
  nextWeekBounds,
  shouldReleaseNextWeek,
  shouldAnnounceCalendar,
  dateFromKey,
  toDateKey,
} from '@/utilities/weeklyCalendars'

describe('weekBounds', () => {
  it('returns the Monday to Sunday week containing the date', () => {
    // Friday 2026-09-04 (local)
    const { mondayStr, sundayStr } = weekBounds(new Date(2026, 8, 4, 15, 0))
    expect(mondayStr).toBe('2026-08-31')
    expect(sundayStr).toBe('2026-09-06')
  })

  it('treats Sunday as the end of the week, not the start', () => {
    const { mondayStr, sundayStr } = weekBounds(new Date(2026, 8, 6, 10, 0))
    expect(mondayStr).toBe('2026-08-31')
    expect(sundayStr).toBe('2026-09-06')
  })

  it('nextWeekBounds is the following Monday to Sunday', () => {
    const { monday } = weekBounds(new Date(2026, 8, 4))
    const next = nextWeekBounds(monday)
    expect(next.mondayStr).toBe('2026-09-07')
    expect(next.sundayStr).toBe('2026-09-13')
  })
})

describe('shouldReleaseNextWeek', () => {
  it('releases on the release day once the release time has passed, team-local', () => {
    expect(shouldReleaseNextWeek({ localDate: '2026-09-04', localTime: '09:00', releaseDay: 'friday' })).toBe(true)
    expect(shouldReleaseNextWeek({ localDate: '2026-09-04', localTime: '08:59', releaseDay: 'friday' })).toBe(false)
  })

  it('stays released for the rest of the week after the release day', () => {
    expect(shouldReleaseNextWeek({ localDate: '2026-09-05', localTime: '00:10', releaseDay: 'friday' })).toBe(true)
    expect(shouldReleaseNextWeek({ localDate: '2026-09-06', localTime: '23:00', releaseDay: 'friday' })).toBe(true)
  })

  it('is not released before the release day', () => {
    expect(shouldReleaseNextWeek({ localDate: '2026-09-03', localTime: '12:00', releaseDay: 'friday' })).toBe(false)
    // Monday release means the whole week is released
    expect(shouldReleaseNextWeek({ localDate: '2026-08-31', localTime: '09:30', releaseDay: 'monday' })).toBe(true)
  })

  it('defaults to Friday and 09:00 when the team has no setting', () => {
    expect(shouldReleaseNextWeek({ localDate: '2026-09-04', localTime: '09:00' })).toBe(true)
    expect(shouldReleaseNextWeek({ localDate: '2026-09-03', localTime: '23:59' })).toBe(false)
  })

  it('honours a custom release time', () => {
    expect(shouldReleaseNextWeek({ localDate: '2026-09-02', localTime: '18:00', releaseDay: 'wednesday', releaseTime: '18:00' })).toBe(true)
    expect(shouldReleaseNextWeek({ localDate: '2026-09-02', localTime: '17:59', releaseDay: 'wednesday', releaseTime: '18:00' })).toBe(false)
  })
})

describe('dateFromKey / toDateKey', () => {
  it('accepts a bare date key', () => {
    expect(dateFromKey('2026-09-07').getDate()).toBe(7)
    expect(toDateKey('2026-09-07')).toBe('2026-09-07')
  })
  it('accepts the ISO timestamps Payload returns for date fields', () => {
    expect(toDateKey('2026-09-07T00:00:00.000Z')).toBe('2026-09-07')
    const d = dateFromKey('2026-09-07T00:00:00.000Z')
    expect(Number.isNaN(d.getTime())).toBe(false)
    expect(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })).toBe('Sep 7')
  })
})

describe('shouldAnnounceCalendar', () => {
  const team = { active: true, discordThreads: { availabilityThreadId: '123456789012345678' } }
  const calendar = { scheduleType: 'calendar', createdVia: 'auto', status: 'active', dateRange: { start: '2026-09-07', end: '2026-09-13' } }

  it('announces an auto-created calendar for a week that has not started', () => {
    expect(shouldAnnounceCalendar(calendar, team, '2026-09-04')).toBe(true)
  })

  it('handles timestamp date ranges the same as bare dates', () => {
    const iso = { ...calendar, dateRange: { start: '2026-09-07T00:00:00.000Z', end: '2026-09-13T00:00:00.000Z' } }
    expect(shouldAnnounceCalendar(iso, team, '2026-09-04')).toBe(true)
    expect(shouldAnnounceCalendar(iso, team, '2026-09-07')).toBe(false)
  })

  it('does not announce the current week (nobody wants a link for a week already underway)', () => {
    expect(shouldAnnounceCalendar(calendar, team, '2026-09-07')).toBe(false)
    expect(shouldAnnounceCalendar(calendar, team, '2026-09-09')).toBe(false)
  })

  it('skips teams without an availability thread or that are inactive', () => {
    expect(shouldAnnounceCalendar(calendar, { active: true, discordThreads: {} }, '2026-09-04')).toBe(false)
    expect(shouldAnnounceCalendar(calendar, { ...team, active: false }, '2026-09-04')).toBe(false)
  })

  it('skips polls that are not auto-created calendars', () => {
    expect(shouldAnnounceCalendar({ ...calendar, scheduleType: 'poll' }, team, '2026-09-04')).toBe(false)
    expect(shouldAnnounceCalendar({ ...calendar, createdVia: 'admin-panel' }, team, '2026-09-04')).toBe(false)
  })
})

it('keeps all seven schedule labels across DST and month boundaries', () => {
  expect(calendarDateKeys('2026-10-26T00:00:00Z', '2026-11-01T00:00:00Z')).toEqual([
    '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01',
  ])
  expect(calendarDateKeys('2026-03-06T00:00:00Z', '2026-03-10T00:00:00Z')).toEqual([
    '2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10',
  ])
  expect(weekBounds(dateFromKey('2026-11-01')).mondayStr).toBe('2026-10-26')
})

it('preserves existing slots once a vote or lineup depends on their times', async () => {
  const { maintainTeamCalendars } = await import('@/utilities/weeklyCalendars')
  const slots = [{ startTime: '19:00', endTime: '21:00', label: 'Custom' }]
  const team = { id: 3, scheduleBlocks: [{ startTime: '20:00', endTime: '22:00', label: 'Standard' }] }
  for (const progress of [{ responses: [{ discordId: 'a' }] }, { schedule: { days: [{}] } }, {}]) {
    const docs = [{ id: 1, timeSlots: slots, ...progress }]
    let reads = 0
    const payload = { find: async () => ({ docs: reads++ === 0 ? [] : docs }), update: async () => ({}) }
    const { current } = await maintainTeamCalendars(payload as any, team, {
      canWrite: true, now: new Date(2026, 11, 13), releaseNextWeek: false,
    })
    expect(current.timeSlots[0].startTime).toBe(Object.keys(progress).length ? '19:00' : '20:00')
  }
})

it('opens just one calendar per week when the release service and visitors arrive together', async () => {
  const { maintainTeamCalendars } = await import('@/utilities/weeklyCalendars')
  const docs: any[] = []
  const payload = {
    find: async ({ where }: any) => {
      const start = where.and.find((clause: any) => clause['dateRange.end'])['dateRange.end'].greater_than_equal
      return { docs: docs.filter(doc => doc.dateRange.start === start) }
    },
    create: async ({ data }: any) => {
      await Promise.resolve()
      docs.push(data)
      return data
    },
  }
  const results = await Promise.all(Array.from({ length: 6 }, () => maintainTeamCalendars(payload as any, { id: 42 }, {
    canWrite: true, now: new Date(2026, 11, 13), releaseNextWeek: true,
  })))
  expect(docs).toHaveLength(2)
  expect(results.flatMap(r => r.created)).toHaveLength(2)
  expect(results.every(r => r.current === docs[0] && r.next === docs[1])).toBe(true)
})

it('uses the calendar wall time for Discord timestamps across midnight and DST', async () => {
  const { slotTimestamp } = await import('@/lib/availability/slot-time')
  const utc = (time: string) => Date.parse(time) / 1000
  expect(slotTimestamp('2026-12-14', '20:30', 'America/New_York')).toBe(utc('2026-12-15T01:30Z'))
  expect(slotTimestamp('2026-03-08', '03:30', 'America/New_York')).toBe(utc('2026-03-08T07:30Z'))
  expect(slotTimestamp('2026-03-08', '02:30', 'America/New_York')).toBeNull()
  expect(slotTimestamp('2026-12-14', '06:00', 'Asia/Tokyo')).toBe(utc('2026-12-13T21:00Z'))
})

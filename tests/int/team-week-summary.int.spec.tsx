import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { WeekScheduleSummary } from '@/components/scheduling/WeekScheduleSummary'

vi.mock('@/components/scheduling/ScheduleContext', () => ({
  useSchedule: () => ({
    data: { team: { roster: [], subs: [] } },
    weekView: 'next',
    viewedCalendar: {
      responses: [{ discordId: '42', discordUsername: 'Moss' }],
      schedule: { days: [
        { enabled: true, date: 'Monday Dec 14', blocks: [
          { activity: 'vod', time: '6 PM', slots: [], scrim: { opponent: 'Old opponent' } },
          { activity: 'match', time: '8 PM', slots: [
            { role: 'Tank', playerId: null }, { role: 'Tank', isTrial: true, playerId: '42' },
            { role: 'DPS', isRinger: true, ringerName: 'Ringer Needed' }, { role: 'Sub' },
          ] },
          { activity: 'free', time: '10 PM', slots: [] },
        ] },
        { enabled: false, date: 'Tuesday Dec 15', blocks: [{ activity: 'scouting', slots: [] }] },
      ] },
    },
  }),
}))

it('shows the selected week, scheduled activities and actual open seats', () => {
  render(<WeekScheduleSummary />)
  for (const text of ["Next Week's Schedule", '2 sessions', 'VOD Review', 'Match', 'Moss', '1/2 filled']) {
    expect(screen.getByText(text)).toBeTruthy()
  }
  expect(screen.queryByText(/Old opponent|Scouting|Roster confirmed|10 PM/)).toBeNull()
})

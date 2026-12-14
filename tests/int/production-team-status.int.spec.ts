import { expect, it, vi } from 'vitest'
import { revalidateTeamsAfterChange } from '@/collections/Teams/hooks/revalidateTeams'

const { schedule, calendar } = vi.hoisted(() => ({ schedule: vi.fn(), calendar: vi.fn() }))
vi.mock('@/discord/services/productionSchedulePost', () => ({
  scheduleProductionScheduleRefresh: schedule,
}))
vi.mock('@/discord/commands/calendar', () => ({ scheduleCalendarChannelRefresh: calendar }))

it('refreshes existing Discord schedules when the last of the two switches turns off', async () => {
  let previousDoc = { id: 7, active: true, faceitEnabled: true }
  async function save(active: boolean, faceitEnabled: boolean) {
    const doc = { id: 7, active, faceitEnabled }
    await revalidateTeamsAfterChange({ doc, previousDoc, operation: 'update' } as never)
    previousDoc = doc
  }
  await save(false, true)
  expect(schedule).not.toHaveBeenCalled()
  await save(false, false)
  await save(false, false)
  expect(schedule).toHaveBeenCalledTimes(1)
  expect(calendar).toHaveBeenCalledTimes(1)
})

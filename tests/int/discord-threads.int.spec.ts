import { beforeEach, expect, it, vi } from 'vitest'
import { ChannelType } from 'discord.js'

const { db, access } = vi.hoisted(() => ({
  db: { find: vi.fn(), create: vi.fn(), update: vi.fn() }, access: vi.fn(),
}))
vi.mock('payload', () => ({ getPayload: async () => db }))
vi.mock('@/payload.config', () => ({ default: {} }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/access', () => ({ resolveAccessForUser: access }))
vi.mock('@/discord/bot', () => ({}))
vi.mock('@/utilities/socialMediaDigest', () => ({ nowInTimezone: () => ({ dateKey: '2026-12-13' }) }))
vi.mock('@/discord/services/calendarRelease', () => ({
  buildAvailabilityEmbed: (team: any, calendar: any) => ({ team: team.name, dates: calendar?.dateRange }),
}))

import { handleThreadKeepAlive } from '@/discord/commands/tka'
import { handleSchedulePoll } from '@/discord/commands/schedulepoll'
import { handleAvailability } from '@/discord/commands/availability'
import { handlePollClose } from '@/discord/handlers/poll-handlers'

const thread = { id: '123', type: ChannelType.PublicThread, isThread: () => true, ownerId: '2' }
function command(): any {
  return {
    channel: thread, channelId: thread.id, message: { id: '1' }, user: { id: '3' },
    deferReply: vi.fn(), editReply: vi.fn(), reply: vi.fn(), options: { getString: () => 'add' },
    memberPermissions: { has: () => false },
  }
}
beforeEach(() => {
  vi.resetAllMocks()
  access.mockResolvedValue({ teamIds: new Set(), canManagePeople: false })
  db.find.mockResolvedValue({ docs: [] })
})

it('does not let an unrelated member change keep-alive settings', async () => {
  const cmd = command()
  await handleThreadKeepAlive(cmd)
  expect(db.create).not.toHaveBeenCalled()
  expect(cmd.editReply.mock.calls[0][0].content).toContain('thread owner')
})
it('lets a thread owner add their thread even when Discord did not cache it', async () => {
  const cmd = command()
  cmd.channel = null
  cmd.client = { channels: { fetch: async () => ({ ...thread, ownerId: '3' }) } }
  await handleThreadKeepAlive(cmd)
  expect(db.create).toHaveBeenCalledTimes(1)
})
it('allows keep-alive changes on a linked team thread only within the user’s teams', async () => {
  access.mockResolvedValue({ teamIds: new Set([4]), canManagePeople: false })
  db.find.mockResolvedValueOnce({ docs: [] }).mockResolvedValueOnce({ docs: [{ id: 9 }] })
    .mockResolvedValueOnce({ docs: [{ id: 4 }] })
  await handleThreadKeepAlive(command())
  const query = db.find.mock.calls[2][0].where.and
  expect(query).toContainEqual({ id: { in: [4] } })
  expect(query[1].or).toContainEqual({ 'discordThreads.scheduleThreadId': { equals: thread.id } })
  expect(db.create).toHaveBeenCalledOnce()
})
it('does not guess which team to post for when the thread is shared', async () => {
  db.find.mockResolvedValue({ docs: [{ id: 1 }, { id: 2 }] })
  for (const run of [handleAvailability, handleSchedulePoll]) {
    const cmd = command()
    await run(cmd)
    expect(cmd.editReply.mock.calls[0][0].content).toMatch(/multiple teams/i)
  }
})
it('reposts the same open week the availability page selects', async () => {
  const dateRange = { start: '2026-12-14', end: '2026-12-20' }
  db.find.mockResolvedValueOnce({ docs: [{ name: 'ELMT', id: 1 }] }).mockResolvedValue({ docs: [{ dateRange }] })
  const cmd = command()
  await handleSchedulePoll(cmd)
  expect(cmd.editReply.mock.calls[0][0].embeds[0].dates).toEqual(dateRange)
})
it('never claims a poll was closed without an endPoll operation', async () => {
  const cmd = command()
  await handlePollClose(cmd)
  expect(cmd.editReply.mock.calls[0][0]).toContain('Could not access')
})

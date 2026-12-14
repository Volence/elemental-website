import { beforeEach, afterEach, expect, it, vi } from 'vitest'

const { db, fetchChannel, record, maintain } = vi.hoisted(() => ({
  db: { find: vi.fn(), findByID: vi.fn(), update: vi.fn(), findGlobal: vi.fn() },
  fetchChannel: vi.fn(), record: vi.fn(), maintain: vi.fn(),
}))
vi.mock('payload', () => ({ getPayload: async () => db }))
vi.mock('@/payload.config', () => ({ default: {} }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/discord/bot', () => {
  const client = { channels: { fetch: fetchChannel }, user: { id: 'bot' } }
  return { getDiscordClient: () => client, ensureDiscordClient: async () => client }
})
vi.mock('@/discord/serviceHealth', () => ({ serviceHealth: { record } }))
vi.mock('@/utilities/weeklyCalendars', async importOriginal => ({
  ...await importOriginal<typeof import('@/utilities/weeklyCalendars')>(), maintainTeamCalendars: maintain,
}))
vi.mock('@/discord/services/socialDigest', () => ({}))

import { runKeepAlive } from '@/discord/services/threadKeepAlive'
import { triggerLiveRosterCheck } from '@/discord/services/twitchLiveRoster'
import { runCalendarReleaseCheck } from '@/discord/services/calendarRelease'
import { runDailyPingCheck } from '@/discord/services/socialDailyPing'

const team = { id: 7, active: true, name: 'Blue', nextWeekReleaseDay: 'friday', discordThreads: { availabilityThreadId: 'room' } }
const next = { id: 2, team: 7, status: 'active', scheduleType: 'calendar', createdVia: 'auto',
  dateRange: { start: '2026-12-14', end: '2026-12-20' } }
beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-13T15:00:00Z'))
  db.find.mockResolvedValue({ docs: [] })
  vi.stubEnv('DISCORD_LIVE_ROSTER_PLAYERS_CHANNEL', '')
  vi.stubEnv('DISCORD_LIVE_ROSTER_CREATORS_CHANNEL', '')
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('only marks confirmed missing threads deleted and does not count a failed edit', async () => {
  db.find.mockResolvedValue({ docs: [1, 2, 3, 4].map(id => ({ id, threadId: String(id) })) })
  const edit = vi.fn().mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce({})
  fetchChannel.mockRejectedValueOnce({ code: 50001, message: 'Missing access' })
    .mockRejectedValueOnce({ code: 10003, message: 'Unknown channel' })
    .mockResolvedValue({ isThread: () => true, manageable: true, setAutoArchiveDuration: edit })
  await runKeepAlive()
  expect(db.update.mock.calls.map(([r]) => r.id)).toEqual([2, 4])
  expect(db.update.mock.calls[0][0].data.status).toBe('deleted')
  expect(record.mock.calls.at(-1)?.[1]).toBe(false)
})
it('reports healthy idle checks for disabled reminders and empty watch lists', async () => {
  db.findGlobal.mockResolvedValue({ dailyPingEnabled: false })
  await runDailyPingCheck()
  await runKeepAlive()
  expect(record.mock.calls.map(([name, ok]) => [name, ok])).toEqual([['social-daily-ping', true], ['thread-keepalive', true]])
})
it('does not mark everyone offline when Twitch fails', async () => {
  vi.stubEnv('TWITCH_CLIENT_ID', 'test')
  vi.stubEnv('TWITCH_CLIENT_SECRET', 'test')
  const request = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: 'test', expires_in: 3600 }) })
    .mockResolvedValue({ ok: false, status: 503 })
  vi.stubGlobal('fetch', request)
  db.find.mockResolvedValue({ docs: [{ twitchUsername: 'blue', isLive: true, id: 2 }] })
  await expect(triggerLiveRosterCheck()).rejects.toThrow()
  expect(db.update).not.toHaveBeenCalled()
  expect(record.mock.calls.at(-1)?.[1]).toBe(false)
})
it('keeps player and creator cards separate from other bot messages in a shared channel', async () => {
  vi.stubEnv('DISCORD_LIVE_ROSTER_PLAYERS_CHANNEL', 'shared')
  vi.stubEnv('DISCORD_LIVE_ROSTER_CREATORS_CHANNEL', 'shared')
  const edit = vi.fn(), send = vi.fn().mockResolvedValue({ id: 'new' })
  const history = [{ author: { id: 'bot' }, id: 'other', embeds: [{ title: 'Other' }], edit }]
  fetchChannel.mockResolvedValue({ isTextBased: () => true, messages: { fetch: async () => history }, send })
  await Promise.all([triggerLiveRosterCheck(), triggerLiveRosterCheck()])
  expect(edit).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledTimes(2)
  expect(db.find).toHaveBeenCalledOnce()
  expect(record.mock.calls.at(-1)?.[1]).toBe(true)
})
it('retries a missed release, then leaves a successfully announced calendar alone', async () => {
  const send = vi.fn().mockRejectedValueOnce(new Error('Temporary')).mockResolvedValue({ id: 'post' })
  db.find.mockResolvedValue({ docs: [team] })
  db.findByID.mockResolvedValue(next)
  maintain.mockResolvedValue({ created: [], next })
  fetchChannel.mockResolvedValue({ send, isThread: () => true })
  await runCalendarReleaseCheck()
  expect(record.mock.calls.at(-1)?.[1]).toBe(false)
  await runCalendarReleaseCheck()
  expect(db.update.mock.calls[0][0].data.discordMessageId).toBe('post')
  db.findByID.mockResolvedValue({ ...next, discordMessageId: 'post' })
  await runCalendarReleaseCheck()
  expect(send).toHaveBeenCalledTimes(2)
})

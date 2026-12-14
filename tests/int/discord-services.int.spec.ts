import { expect, it, vi } from 'vitest'
const { start, stop, attach, cleanup, client } = vi.hoisted(() => ({
  start: vi.fn(), stop: vi.fn(), attach: vi.fn(), cleanup: vi.fn(), client: {},
}))
vi.mock('@/discord/bot', () => ({ getDiscordClient: () => client, shutdownDiscordBot: vi.fn() }))
vi.mock('@/discord/logging', () => ({ setupLogging: attach }))
vi.mock('@/discord/handlers/interactions', () => ({ setupInteractionHandlers: vi.fn() }))
vi.mock('@/discord/services/calendarRelease', () => ({ startCalendarRelease: start, stopCalendarRelease: stop }))
vi.mock('@/discord/services/socialDailyPing', () => ({ startSocialDailyPing: start, stopSocialDailyPing: stop }))
vi.mock('@/discord/services/threadKeepAlive', () => ({ startThreadKeepAlive: start, stopThreadKeepAlive: stop }))
vi.mock('@/discord/services/twitchLiveRoster', () => ({ startTwitchLiveRoster: start, stopTwitchLiveRoster: stop }))
vi.mock('@/discord/services/productionSchedulePost', () => ({ startWeeklySchedulePost: start, stopWeeklySchedulePost: stop }))
vi.mock('@/discord/commands/calendar', () => ({ startCalendarChannelRefresh: start, stopCalendarChannelRefresh: stop }))
vi.mock('@/discord/services/pugVoice', () => ({ startPugVoiceSweep: start, stopPugVoiceSweep: stop }))
vi.mock('@/discord/serviceHealth', () => ({ serviceHealth: { register: vi.fn(), startStalenessChecker: start, stopStalenessChecker: stop } }))
import { startDiscordServices, stopDiscordServices } from '@/discord/services/runtime'

it('attaches logging and timers once per connection and restarts them after a handoff', () => {
  attach.mockReturnValue(cleanup)
  startDiscordServices(client as any, {} as any)
  startDiscordServices(client as any, {} as any)
  expect(start).toHaveBeenCalledTimes(8)
  expect(attach).toHaveBeenCalledOnce()
  stopDiscordServices()
  stopDiscordServices()
  expect(stop).toHaveBeenCalledTimes(8)
  expect(cleanup).toHaveBeenCalledOnce()
  startDiscordServices(client as any, {} as any)
  expect(start).toHaveBeenCalledTimes(16)
  stopDiscordServices()
})

import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { matchRegionOptions } from '@/utilities/matchSearch'

const { put, login, destroy } = vi.hoisted(() => ({ put: vi.fn(), login: vi.fn(), destroy: vi.fn() }))
vi.mock('discord.js', async importOriginal => ({
  ...await importOriginal<typeof import('discord.js')>(),
  Client: class { on() {} once() {} login = login; destroy = destroy },
  REST: class { setToken() { return this } put = put },
}))
vi.mock('payload', () => ({ getPayload: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/discord/services/runtime', () => ({ stopDiscordServices: vi.fn() }))
vi.mock('@/discord/handlers/interactions', () => ({ resetInteractionHandlers: vi.fn() }))
vi.mock('@/discord/handlers/poll-handlers', () => ({ stopPollNotificationPolling: vi.fn() }))

import { buildCommands, registerCommands } from '@/discord/commands/register'
import { allowDiscordRestart, ensureDiscordClient, getDiscordClient, shutdownDiscordBot } from '@/discord/bot'

beforeEach(() => {
  allowDiscordRestart()
  vi.stubEnv('DISCORD_BOT_TOKEN', 'mock')
  vi.stubEnv('DISCORD_GUILD_ID', '1000')
  vi.stubEnv('DISCORD_CLIENT_ID', '2000')
})
afterEach(async () => {
  await shutdownDiscordBot()
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

it('does not expose a client while login is pending and retries a failed login', async () => {
  let fail!: (e: Error) => void
  login.mockReturnValueOnce(new Promise((_, reject) => { fail = reject }))
  const a = ensureDiscordClient(), b = ensureDiscordClient()
  const before = getDiscordClient()
  fail(new Error('test login failure'))
  const outcomes = await Promise.allSettled([a, b])
  expect(before).toBeNull()
  expect(outcomes.map(o => o.status)).toEqual(['rejected', 'rejected'])
  expect(login).toHaveBeenCalledTimes(1)
  expect(await ensureDiscordClient()).toBeTruthy()
  expect(login).toHaveBeenCalledTimes(2)
})
it('cannot resurrect a client shut down while connecting', async () => {
  let done!: () => void
  login.mockReturnValueOnce(new Promise<void>(resolve => { done = resolve }))
  const first = ensureDiscordClient()
  await shutdownDiscordBot()
  allowDiscordRestart()
  const current = await ensureDiscordClient()
  done()
  expect(await first).toBeNull()
  expect(getDiscordClient()).toBe(current)
})
it('keeps the primary commands and reports isolated region registration failures', async () => {
  put.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('no scope')).mockResolvedValueOnce([])
  const report = await registerCommands({ find: async () => ({ docs: [
    { guildId: '1000' }, { guildId: '3000' }, { guildId: '4000' },
  ] }) })
  expect(put).toHaveBeenCalledTimes(3)
  expect(report).toMatchObject([{ guildId: '1000', ok: true }, { guildId: '3000', ok: false }, { guildId: '4000', ok: true }])
  expect(put.mock.calls[0][1].body.map((c: any) => c.name)).toContain('pug')
  expect(put.mock.calls[2][1].body.map((c: any) => c.name)).not.toContain('calendar')
})
it('offers every website match region in both social commands', () => {
  for (const name of ['matches-post', 'daily-results']) {
    const data: any = buildCommands().find(cmd => cmd.name === name)
    expect(data.options[0].choices.map((c: any) => c.value)).toEqual(matchRegionOptions.map(r => r.value))
  }
})

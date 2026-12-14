import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { execute, ready, boot } = vi.hoisted(() => ({ execute: vi.fn(), ready: vi.fn(), boot: vi.fn() }))
vi.mock('payload', () => ({ getPayload: boot }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/discord/bot', () => ({ getDiscordClient: () => ({ isReady: ready }) }))
import { GET } from '@/app/api/health/ready/route'

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('DEPLOY_PROBE_ONLY', 'false')
  vi.stubEnv('DISCORD_BOT_TOKEN', 'fixture')
  boot.mockResolvedValue({ db: { drizzle: { execute } }, collections: { people: {} } })
  ready.mockReturnValue(true)
})
afterEach(() => vi.unstubAllEnvs())

it('does not accept a booted CMS with an inaccessible database or missing columns', async () => {
  execute.mockRejectedValue(new Error('fixture database error'))
  const response = await GET()
  expect(response.status).toBe(503)
  expect(await response.text()).not.toContain('fixture database error')
})
it('requires the configured gateway on the live instance', async () => {
  ready.mockReturnValue(false)
  expect((await GET()).status).toBe(503)
})
it('allows the isolated candidate to check schema without starting a bot', async () => {
  vi.stubEnv('DEPLOY_PROBE_ONLY', 'true')
  expect((await GET()).status).toBe(200)
  expect(execute).toHaveBeenCalledOnce()
  expect(ready).not.toHaveBeenCalled()
})
it('supports installations without a bot', async () => {
  vi.stubEnv('DISCORD_BOT_TOKEN', '')
  expect((await GET()).status).toBe(200)
  expect(ready).not.toHaveBeenCalled()
})

import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { fetchMessage, send, find, update } = vi.hoisted(() => ({
  fetchMessage: vi.fn(),
  send: vi.fn(),
  find: vi.fn(),
  update: vi.fn(),
}))
vi.mock('payload', () => ({
  getPayload: async () => ({
    find,
    update,
    db: {
      beginTransaction: async () => 1,
      commitTransaction: vi.fn(),
      rollbackTransaction: vi.fn(),
    },
  }),
}))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/discord/bot', () => ({
  ensureDiscordClient: async () => ({
    user: { id: 'bot' },
    channels: {
      fetch: async () => ({
        isTextBased: () => true,
        messages: { fetch: fetchMessage },
        send,
      }),
    },
  }),
}))
import { updateFaceitChannel } from '@/discord/services/faceitUpdates'

const team = {
  id: 1,
  name: 'Alpha',
  region: 'NA',
  active: true,
  faceitEnabled: true,
  discordFaceitUpdateMessageId: '123',
}
const season = {
  id: 10,
  team: 1,
  isActive: true,
  division: 'Expert',
  standings: { wins: 2, losses: 1 },
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('DISCORD_FACEIT_UPDATES_CHANNEL', 'channel')
  find.mockImplementation(({ collection }) => ({
    docs: collection === 'teams' ? [team] : collection === 'faceit-seasons' ? [season] : [],
  }))
  send.mockResolvedValue({ id: '456' })
})
afterEach(() => vi.unstubAllEnvs())

it('does not send duplicates or forget an ID on transient Discord errors', async () => {
  fetchMessage.mockRejectedValue(new Error('Server busy'))
  await expect(updateFaceitChannel()).rejects.toThrow('Server busy')
  expect(send).not.toHaveBeenCalled()
  expect(update).not.toHaveBeenCalled()
})
it('replaces a confirmed missing embed and saves the replacement ID', async () => {
  fetchMessage.mockRejectedValue({ code: 10008 })
  await updateFaceitChannel()
  expect(send).toHaveBeenCalledTimes(1)
  expect(update.mock.calls[0][0].data.discordFaceitUpdateMessageId).toBe('456')
})
it('leaves unrelated bot posts alone even when a saved ID is stale', async () => {
  const edit = vi.fn(),
    remove = vi.fn()
  fetchMessage.mockResolvedValue({
    id: '123',
    author: { id: 'bot' },
    embeds: [{ fields: [] }],
    edit,
    delete: remove,
  })
  await updateFaceitChannel()
  expect(edit).not.toHaveBeenCalled()
  expect(remove).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledTimes(1)
})
it('reuses tracked posts in chronological order even if team order changes', async () => {
  const beta = { ...team, id: 2, name: 'Beta', discordFaceitUpdateMessageId: '100' }
  find.mockImplementation(({ collection }) => ({
    docs:
      collection === 'teams'
        ? [beta, team]
        : collection === 'faceit-seasons'
          ? [season, { ...season, team: 2, id: 11 }]
          : [],
  }))
  const order: string[] = []
  fetchMessage.mockImplementation(async (id) => ({
    id,
    createdTimestamp: Number(id),
    author: { id: 'bot' },
    embeds: [{ fields: [{ name: 'Standings' }, { name: 'Recent Results' }] }],
    edit: async ({ embeds }: any) => {
      order.push(id + ' ' + embeds[0].data.title)
      return { id }
    },
  }))
  await updateFaceitChannel()
  expect(order).toEqual(['100 Alpha', '123 Beta'])
  expect(send).not.toHaveBeenCalled()
})

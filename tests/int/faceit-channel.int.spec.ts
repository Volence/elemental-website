import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { fetchMessage, send, find, update, canRead } = vi.hoisted(() => ({
  fetchMessage: vi.fn(),
  canRead: vi.fn(),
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
        permissionsFor: () => ({ has: canRead }),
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
  canRead.mockReturnValue(true)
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
  fetchMessage.mockResolvedValue(new Map())
  await updateFaceitChannel()
  expect(send).toHaveBeenCalledTimes(1)
  expect(update.mock.calls[0][0].data.discordFaceitUpdateMessageId).toBe('456')
})
it('leaves unrelated bot posts alone even when a saved ID is stale', async () => {
  const edit = vi.fn(),
    remove = vi.fn()
  fetchMessage.mockResolvedValue(
    new Map([
      [
        '123',
        {
          id: '123',
          author: { id: 'bot' },
          embeds: [{ fields: [] }],
          edit,
          delete: remove,
        },
      ],
    ]),
  )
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
  fetchMessage.mockResolvedValue(
    new Map(
      ['123', '100'].map((id) => [
        id,
        {
          id,
          createdTimestamp: Number(id),
          author: { id: 'bot' },
          embeds: [{ fields: [{ name: 'Standings' }, { name: 'Recent Results' }] }],
          edit: async ({ embeds }: any) => {
            order.push(id + ' ' + embeds[0].data.title)
            return { id }
          },
        },
      ]),
    ),
  )
  await updateFaceitChannel()
  expect(order).toEqual(['100 Alpha', '123 Beta'])
  expect(send).not.toHaveBeenCalled()
})

function card(id: string, title: string) {
  return {
    id,
    createdTimestamp: Number(id),
    author: { id: 'bot' },
    embeds: [
      {
        title,
        footer: { text: 'Last updated' },
        fields: [{ name: 'Standings' }, { name: 'Recent Results' }],
      },
    ],
    edit: vi.fn().mockResolvedValue({ id }),
    delete: vi.fn(),
  }
}

it('recovers a lost ID from uncached history, even on a later page', async () => {
  const old = card('88', '☄️  Alpha')
  const page = new Map(
    Array.from({ length: 100 }, (_, i) => {
      const id = String(300 - i)
      return [id, { ...card(id, 'Alpha'), interactionMetadata: { id: 'command' } }]
    }),
  )
  fetchMessage.mockResolvedValueOnce(page).mockResolvedValueOnce(new Map([[old.id, old]]))
  await updateFaceitChannel()
  expect(fetchMessage).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ before: '201', cache: false }),
  )
  expect(old.edit).toHaveBeenCalledTimes(1)
  expect(send).not.toHaveBeenCalled()
  expect(update.mock.calls[0][0].data.discordFaceitUpdateMessageId).toBe(old.id)
})

it('prefers tracked cards over older duplicates and leaves unrelated posts alone', async () => {
  const current = card('123', 'Alpha'),
    stale = card('90', 'Alpha')
  fetchMessage.mockResolvedValue(
    new Map([
      [current.id, current],
      [stale.id, stale],
    ]),
  )
  await updateFaceitChannel()
  expect(current.edit).toHaveBeenCalledOnce()
  expect(stale.edit).not.toHaveBeenCalled()
  expect(stale.delete).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

it('stops before writing if the bot cannot read channel history', async () => {
  canRead.mockReturnValue(false)
  fetchMessage.mockResolvedValue(new Map())
  await expect(updateFaceitChannel()).rejects.toThrow(/Read Message History/)
  expect(send).not.toHaveBeenCalled()
  expect(update).not.toHaveBeenCalled()
})

it('only uses the active season for playoffs and results and hides unplayed ranks', async () => {
  const current = card('123', 'Alpha')
  fetchMessage.mockResolvedValue(new Map([[current.id, current]]))
  find.mockImplementation(({ collection }) => ({
    docs:
      collection === 'teams'
        ? [team]
        : collection === 'faceit-seasons'
          ? [
              {
                ...season,
                standings: { wins: 0, losses: 0, matchesPlayed: 0, currentRank: 3, totalTeams: 92 },
              },
              { ...season, id: 9, isActive: false, inPlayoffs: true },
            ]
          : [],
  }))
  await updateFaceitChannel()
  const fields = current.edit.mock.calls[0][0].embeds[0].data.fields
  expect(fields.map((f: { name: string }) => f.name)).toEqual(['Standings', 'Recent Results'])
  expect(fields[0].value).not.toContain('#3')
  expect(find.mock.calls.find(([q]) => q.collection === 'matches')?.[0].where.and).toContainEqual({
    faceitSeasonId: { equals: 10 },
  })
})

it('shows tied ranks and only the current bracket on a team card', async () => {
  const current = card('123', 'Alpha')
  fetchMessage.mockResolvedValue(new Map([[current.id, current]]))
  const active = {
    ...season,
    seasonName: 'Season 11 Expert NA',
    inPlayoffs: true,
    standings: { wins: 1, losses: 0, currentRank: 1, rankEnd: 2, totalTeams: 49 },
    playoffStandings: { wins: 2, losses: 1 },
  }
  find.mockImplementation(({ collection }) => ({
    docs: collection === 'teams' ? [team] : collection === 'faceit-seasons' ? [active] : [],
  }))
  await updateFaceitChannel()
  const fields = current.edit.mock.calls[0][0].embeds[0].data.fields
  expect(fields[0].value).toContain('Season 11 Expert NA')
  expect(fields[0].value).toContain('Tied **#1** of 49')
  expect(fields[1]).toMatchObject({ name: 'Playoffs', value: 'Record: **2-1**' })
})

it('keeps a recovered post when a database write fails and can retry without a send', async () => {
  const old = card('88', 'Alpha')
  fetchMessage.mockResolvedValue(new Map([[old.id, old]]))
  update.mockRejectedValueOnce(new Error('Database unavailable'))
  await expect(updateFaceitChannel()).rejects.toThrow('Database unavailable')
  await updateFaceitChannel()
  expect(old.delete).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
  expect(update.mock.calls[1][0].data.discordFaceitUpdateMessageId).toBe(old.id)
})

import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Collection } from 'discord.js'
import { getPayload } from 'payload'
import { ensureDiscordClient } from '@/discord/bot'
import { refreshStaffCards, postOrUpdateTeamCard, refreshAllTeamCards, updateAllTeamCards } from '@/discord/services/teamCards'

vi.mock('@/discord/bot', () => ({ ensureDiscordClient: vi.fn() }))
vi.mock('payload', () => ({ getPayload: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))

const history = new Collection<string, any>()
const teams = [
  { id: 1, name: 'Water', region: 'NA', rating: 'FACEIT Intermediate', competitiveRating: 4100 },
  { id: 2, name: 'Inferno', region: 'NA', rating: 'FACEIT Intermediate', competitiveRating: 4400 },
  { id: 3, name: 'ELMT', region: 'NA', rating: 'FACEIT Expert' },
  { id: 4, name: 'Other', region: 'EMEA', rating: 'FACEIT Masters' },
].map(t => ({ ...t, active: true, slug: t.name.toLowerCase(), discordCardMessageId: String(100 + t.id) }))

function add(id: string, embed: any, author = 'bot') {
  const row = {
    id, author: { id: author }, embeds: [embed],
    edit: async ({ embeds }: any) => { row.embeds = [embeds[0].toJSON()]; return row },
    delete: async () => history.delete(id),
  }
  history.set(id, row)
  return row
}

beforeEach(() => {
  vi.stubEnv('DISCORD_CARDS_CHANNEL', 'server-info')
  history.clear()
  for (const t of teams) {
    t.discordCardMessageId = String(100 + t.id)
    add(t.discordCardMessageId, { title: t.name, url: 'https://elmt.gg/teams/' + t.slug, footer: { text: 'Last updated' } })
  }
  add('105', { title: '👑 Owner', footer: { text: '1 member' } })
  add('106', { title: 'Other note' }, 'moderator')
  let next = 107
  const channel = {
    isTextBased: () => true, permissionsFor: () => ({ has: () => true }),
    messages: {
      fetch: async (arg: any) => {
        if (typeof arg !== 'string') return new Collection([...history].reverse())
        if (!history.has(arg)) throw Object.assign(new Error('Unknown Message'), { code: 10008 })
        return history.get(arg)
      },
    },
    send: async ({ embeds }: any) => add(String(next++), embeds[0].toJSON()),
  }
  vi.mocked(ensureDiscordClient).mockResolvedValue({ user: { id: 'bot' }, channels: { fetch: async () => channel } } as any)
  vi.mocked(getPayload).mockResolvedValue({
    find: async ({ collection }: any) => ({ docs: collection === 'teams' ? structuredClone(teams) :
      [{ id: 1, name: 'A', titles: [{ title: 'owner' }] }] }),
    findByID: async ({ id }: any) => structuredClone(teams.find(t => t.id === id)),
    update: async ({ id, data }: any) => Object.assign(teams.find(t => t.id === id)!, data),
  } as any)
})
afterEach(() => vi.unstubAllEnvs())

function checkOrder() {
  expect(history.get('106')?.embeds[0].title).toBe('Other note')
  expect([...history.values()].filter(m => m.author.id === 'bot').map(m => m.embeds[0].title))
    .toEqual(['👑 Owner', 'ELMT', 'Inferno', 'Water', 'Other'])
  for (const t of teams) expect(history.get(t.discordCardMessageId)?.embeds[0].title).toBe(t.name)
}

it('repairs staff, region, division and SR order during a single team edit', async () => {
  await postOrUpdateTeamCard({ teamId: 1 })
  checkOrder()
  expect([...history.keys()]).toEqual(['101', '102', '103', '104', '105', '106'])
})

it('does not append a missing flagship card twice under overlapping updates', async () => {
  history.delete('103')
  await Promise.all([postOrUpdateTeamCard({ teamId: 3 }), postOrUpdateTeamCard({ teamId: 3 })])
  checkOrder()
})

it('preserves unrelated messages on a full rebuild', async () => {
  await refreshAllTeamCards()
  checkOrder()
})

it('repairs order on soft refresh without deleting or reposting existing messages', async () => {
  const ids = [...history.keys()]
  expect(await updateAllTeamCards()).toBe(4)
  checkOrder()
  expect([...history.keys()]).toEqual(ids)
})

it('leaves team lookup replies alone during a rebuild', async () => {
  const reply = add('120', history.get('101').embeds[0])
  Object.assign(reply, { interactionMetadata: { id: 'lookup' } })
  await refreshAllTeamCards()
  expect(history.get('120')).toBe(reply)
})

it('reorders displaced cards after a staff change without rewriting settled teams', async () => {
  await refreshStaffCards()
  checkOrder()
  const edit = vi.spyOn(history.get('102'), 'edit')
  history.get('101').embeds[0].description = 'former staff'
  await refreshStaffCards()
  expect(history.get('101').embeds[0].description).not.toContain('former staff')
  expect(edit).not.toHaveBeenCalled()
})

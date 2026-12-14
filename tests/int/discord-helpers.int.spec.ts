import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Collection, PermissionFlagsBits } from 'discord.js'

const { guild, db } = vi.hoisted(() => ({
  guild: { channels: { fetch: vi.fn(), create: vi.fn() }, roles: { fetch: vi.fn(), create: vi.fn(), everyone: { id: 'everyone' } } },
  db: { findByID: vi.fn(), update: vi.fn(), kv: new Map() },
}))
vi.mock('@/utilities/apiAuth', () => ({
  authenticateRequest: async () => ({ success: true, data: { user: {} } }), requireAdmin: () => null,
}))
vi.mock('@/discord/serverRegistry', () => ({ resolveGuildId: () => 'guild' }))
vi.mock('@/discord/bot', () => ({ ensureDiscordClient: async () => ({ guilds: { fetch: async () => guild } }) }))
vi.mock('payload', () => ({ getPayload: async () => db }))
vi.mock('@payload-config', () => ({ default: {} }))

import { POST as move } from '@/app/api/discord/server/move/route'
import { POST as create } from '@/app/api/discord/server/create-channel/route'
import { POST as remove } from '@/app/api/discord/server/delete/route'
import { POST as provision } from '@/app/api/discord/provision-team/route'
import { POST as apply } from '@/app/api/discord/templates/apply/route'

const req = (body: object): any => ({ json: async () => body })
const channels = new Collection<string, any>()
const roles = new Collection<string, any>()
const category = { id: 'parent', type: 4, name: 'Private', delete: vi.fn() }
const chat = { id: 'chat', parentId: 'parent', type: 0, name: 'chat', setParent: vi.fn(), setPosition: vi.fn(), delete: vi.fn() }
const target = { ...chat, id: 'forum', type: 15, position: 3, delete: vi.fn() }
const forum = vi.fn()
beforeEach(() => {
  vi.resetAllMocks()
  db.kv.clear()
  channels.clear()
  roles.clear()
  Object.assign(guild.channels, { cache: channels })
  Object.assign(guild.roles, { cache: roles })
  for (const c of [category, chat, target]) channels.set(c.id, c)
  guild.channels.fetch.mockImplementation((id) => id ? channels.get(id) : channels)
  guild.roles.fetch.mockResolvedValue(roles)
  guild.roles.create.mockImplementation(({ name }) => {
    const role = { name, id: 'role-' + roles.size }
    roles.set(role.id, role)
    return role
  })
  guild.channels.create.mockImplementation(({ name, type, parent }) => {
    const channel = { name, type, parentId: parent, id: String(channels.size), threads: { create: forum } }
    channels.set(channel.id, channel)
    return channel
  })
  forum.mockImplementation(({ name }) => {
    const thread = { id: 'thread-' + name, name, isThread: () => true }
    channels.set(thread.id, thread)
    return thread
  })
  db.findByID.mockResolvedValue({ id: 1, name: 'Calendar', brandingPrimary: '#112233' })
})
afterEach(() => vi.restoreAllMocks())
const order = { type: 'channel', parentId: 'parent', id: 'chat', targetId: 'forum', position: 1 }

it('moves within the Discord sort group without resetting private permissions', async () => {
  expect((await move(req(order))).ok).toBe(true)
  expect(chat.setParent).not.toHaveBeenCalled()
  expect(chat.setPosition).toHaveBeenCalledWith(3)
})
it('rejects stale, cross-category or voice-to-text reordering', async () => {
  channels.set('voice', { ...target, type: 2 })
  for (const change of [{ targetId: 'voice' }, { parentId: 'different' }, { targetId: 'gone' }]) {
    expect((await move(req({ ...order, ...change }))).ok).toBe(false)
  }
  expect(chat.setPosition).not.toHaveBeenCalled()
})
it('does not create a fallback text channel for an invalid request', async () => {
  for (const change of [{ type: 4 }, { name: '  ' }, { parentId: 'chat' }, { name: 'x'.repeat(101) }]) {
    expect((await create(req({ name: 'private', type: 0, parentId: 'parent', ...change }))).status).toBe(400)
  }
  expect(guild.channels.create).not.toHaveBeenCalled()
})
it('keeps a category and reports partial progress when a child cannot be deleted', async () => {
  target.delete.mockRejectedValue(new Error('permission denied'))
  const result = await remove(req({ id: 'parent', type: 'category', childIds: ['chat', 'forum'] }))
  expect(result.ok).toBe(false)
  expect(category.delete).not.toHaveBeenCalled()
  expect((await result.json()).deletedChannels).toBe(1)
})
it('rejects accidental repeat provisioning', async () => {
  db.findByID.mockResolvedValue({ id: 1, name: 'Blue', discordProvisioned: true })
  expect((await provision(req({ teamId: 1 }))).status).toBe(409)
  expect(guild.roles.create).not.toHaveBeenCalled()
})
it('keeps a private template private even when its original @everyone allowed access', async () => {
  roles.set('everyone', { id: 'everyone', name: '@everyone' })
  db.findByID.mockResolvedValue({ templateData: {
    roles: [{ name: '@everyone', permissions: { ViewChannel: true, ReadMessageHistory: true } }],
    channels: [],
  } })
  const response = await apply(req({ templateId: 2, categoryName: 'New', isPrivate: true }))
  expect(response.ok).toBe(true)
  const rules = guild.channels.create.mock.calls[0][0].permissionOverwrites
  expect(rules).toHaveLength(1)
  expect(rules[0].deny).toContain(PermissionFlagsBits.ViewChannel)
  expect(rules[0].allow).not.toContain(PermissionFlagsBits.ViewChannel)
})

it('does not delete channels added after confirmation opened', async () => {
  expect((await remove(req({ id: 'parent', type: 'category', childIds: ['chat'] }))).status).toBe(409)
  expect(chat.delete).not.toHaveBeenCalled()
})
it('resumes after a forum failure and creates private rooms with their final permissions', async () => {
  forum.mockRejectedValueOnce(new Error('Try again'))
  const input = { teamId: 1, emoji: '⚡' }
  expect((await provision(req(input))).ok).toBe(false)
  expect(db.update).not.toHaveBeenCalled()
  const result = await provision(req(input))
  expect(result.ok, JSON.stringify(await result.json())).toBe(true)
  expect(guild.roles.create).toHaveBeenCalledTimes(2)
  expect(guild.channels.create).toHaveBeenCalledTimes(8)
  const room = guild.channels.create.mock.calls.find(([c]) => c.name.endsWith('private-chat'))![0]
  const access = room.permissionOverwrites.find((o: any) => o.id === 'role-1')
  expect(access.deny).toContain(PermissionFlagsBits.ViewChannel)
  expect(access.allow).not.toContain(PermissionFlagsBits.ViewChannel)
  expect(db.update.mock.calls[0][0].data.discordThreads).toEqual({
    availabilityThreadId: 'thread-Calendar Availability', calendarThreadId: 'thread-Calendar Calendar',
    scheduleThreadId: 'thread-Calendar Schedule', scrimCodesThreadId: 'thread-Calendar Scrim Codes',
  })
})
it('checks every template channel and role before creating anything', async () => {
  for (const data of [
    { channels: [{ type: 0, name: ' ' }] },
    { channels: [{ type: 4, name: 'nested' }] },
    { channels: [], roles: [{ name: 'Unknown', permissions: { ViewChannel: false } }] },
  ]) {
    db.findByID.mockResolvedValue({ templateData: data })
    expect((await apply(req({ templateId: 1, categoryName: 'New' }))).status).toBe(400)
  }
  expect(guild.channels.create).not.toHaveBeenCalled()
})
it('resumes a failed template without creating a second category or losing progress', async () => {
  db.findByID.mockResolvedValue({ templateData: { channels: [{ name: 'chat', type: 0 }, { name: 'voice', type: 2 }] } })
  const createItem = guild.channels.create.getMockImplementation()!
  guild.channels.create.mockImplementationOnce(createItem).mockImplementationOnce(createItem)
    .mockRejectedValueOnce(new Error('Temporary error'))
  const data = { templateId: 1, categoryName: 'New' }
  expect((await apply(req(data))).status).toBe(502)
  expect((await apply(req({ ...data, customizedChannels: [] }))).status).toBe(409)
  expect((await apply(req(data))).ok).toBe(true)
  expect(guild.channels.create.mock.calls.map(([c]) => c.name)).toEqual(['New', 'chat', 'voice', 'voice'])
})

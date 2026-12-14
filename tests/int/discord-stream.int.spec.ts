import { beforeEach, expect, it, vi } from 'vitest'

const { db, send, access } = vi.hoisted(() => ({
  db: { findGlobal: vi.fn(), findByID: vi.fn(), find: vi.fn() }, send: vi.fn(), access: vi.fn(),
}))
vi.mock('payload', () => ({ getPayload: async () => db }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('@/discord/bot', () => ({}))
vi.mock('@/access', () => ({ resolveAccessForUser: access }))

import { handleStreamAnnounceButton, handleStreamAnnouncePick } from '@/discord/handlers/streamAnnounce'

const settings = {
  schedulePost: { matchIds: '8,9', staffMessageIds: '501,502' },
  streamChannels: [{ label: 'First', url: 'https://example.org/one' }, { label: 'Second', url: 'https://example.org/two' }],
  schedulePublicChannelId: '222', streamPingRoleId: '333',
}
const match = {
  id: 8, date: new Date().toISOString(), status: 'scheduled', team1Type: 'internal', team1Internal: { name: 'Inferno' },
  productionWorkflow: { includeInSchedule: true, coverageStatus: 'partial' },
}
beforeEach(() => {
  vi.resetAllMocks()
  db.findGlobal.mockResolvedValue(settings)
  db.find.mockResolvedValue({ docs: [{ id: 2 }] })
  db.findByID.mockResolvedValue(match)
  access.mockResolvedValue({ departments: { production: 'member' } })
  send.mockResolvedValue({ url: 'https://example.org/post' })
})
async function button(message = '501') {
  const cmd: any = {
    user: { id: '1' }, message: { id: message }, customId: 'stream_announce:8',
    deferReply: vi.fn(), editReply: vi.fn(),
  }
  await handleStreamAnnounceButton(cmd)
  return cmd.editReply.mock.calls[0][0]
}
async function pick() {
  const result = await button()
  const menu = result.components[0].toJSON().components[0]
  return () => handleStreamAnnouncePick({
    user: { id: '1' }, customId: menu.custom_id, values: [menu.options[0].value],
    client: { channels: { fetch: async () => ({ send }) } },
    deferUpdate: vi.fn(), editReply: vi.fn(),
  } as any)
}
it('never offers live pings from an obsolete staff post or archived account', async () => {
  expect((await button('499')).components).toBeUndefined()
  db.find.mockResolvedValue({ docs: [{ id: 2, isInactive: true }] })
  expect((await button()).components).toBeUndefined()
})
it('uses the selected URL even when streams are reordered', async () => {
  const choose = await pick()
  db.findGlobal.mockResolvedValue({ ...settings, streamChannels: [...settings.streamChannels].reverse() })
  await choose()
  expect(send).toHaveBeenCalledWith(expect.objectContaining({
    content: expect.stringContaining('https://example.org/one'), allowedMentions: { roles: ['333'] },
  }))
})
it.each(['cancelled', 'retired team', 'rescheduled', 'unselected', 'uncovered', 'replaced post', 'changed destination', 'access revoked'])(
  'checks again before publishing when %s', async reason => {
    const choose = await pick()
    if (reason === 'cancelled') db.findByID.mockResolvedValue({ ...match, status: 'cancelled' })
    if (reason === 'retired team') db.findByID.mockResolvedValue({ ...match, team1Internal: { name: 'Inferno', active: false, faceitEnabled: false } })
    if (reason === 'rescheduled') db.findByID.mockResolvedValue({ ...match, date: new Date(Date.now() + 86400000).toISOString() })
    if (reason === 'unselected') db.findGlobal.mockResolvedValue({ ...settings, schedulePost: { ...settings.schedulePost, matchIds: '9' } })
    if (reason === 'uncovered') db.findByID.mockResolvedValue({ ...match, productionWorkflow: { includeInSchedule: true, coverageStatus: 'none' } })
    if (reason === 'replaced post') db.findGlobal.mockResolvedValue({ ...settings, schedulePost: { ...settings.schedulePost, staffMessageIds: '502' } })
    if (reason === 'changed destination') db.findGlobal.mockResolvedValue({ ...settings, schedulePublicChannelId: '444' })
    if (reason === 'access revoked') access.mockResolvedValue({ departments: { production: 'none' } })
    await choose()
    expect(send).not.toHaveBeenCalled()
  })

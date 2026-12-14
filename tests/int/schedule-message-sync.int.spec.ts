import { describe, expect, it, vi } from 'vitest'

vi.mock('@/discord/bot', () => ({ ensureDiscordClient: vi.fn() }))
vi.mock('payload', () => ({ getPayload: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))

import { syncScheduleMessages } from '@/discord/handlers/publish-schedule'

/** A channel whose messages are kept in send order, like Discord's history. */
function fakeChannel(initial: string[]) {
  let nextId = 100
  const history: Array<{ id: string; content: string }> = initial.map((content, i) => ({ id: String(i + 1), content }))
  const toMessage = (entry: { id: string; content: string }) => ({
    id: entry.id,
    edit: async (content: any) => {
      entry.content = typeof content === 'string' ? content : content.content
      return toMessage(entry)
    },
    delete: async () => {
      const i = history.indexOf(entry)
      if (i >= 0) history.splice(i, 1)
    },
  })
  const channel = {
    messages: {
      fetch: async (id: string) => {
        const entry = history.find((m) => m.id === id)
        if (!entry) throw Object.assign(new Error('Unknown Message'), { code: 10008 })
        return toMessage(entry)
      },
    },
    send: async (content: any) => {
      const entry = { id: String(nextId++), content: typeof content === 'string' ? content : content.content }
      history.push(entry)
      return toMessage(entry)
    },
  }
  return { channel: channel as any, history }
}

describe('syncScheduleMessages', () => {
  it('edits in place when the post still fits in the messages it has', async () => {
    const { channel, history } = fakeChannel(['old A', 'old B', 'chat'])
    const ids = await syncScheduleMessages(channel, ['1', '2'], ['new A'])
    expect(ids).toEqual(['1'])
    expect(history.map((m) => m.content)).toEqual(['new A', 'chat'])
  })

  it('sends the whole post again when it grows, so its parts stay together', async () => {
    const { channel, history } = fakeChannel(['old A', 'chat'])
    const ids = await syncScheduleMessages(channel, ['1'], ['new A', 'new B'])
    expect(ids).toEqual(['100', '101'])
    expect(history.map((m) => m.content)).toEqual(['chat', 'new A', 'new B'])
  })

  it('sends the whole post again when one of its messages was deleted', async () => {
    const { channel, history } = fakeChannel(['old A', 'chat'])
    const ids = await syncScheduleMessages(channel, ['1', 'gone'], ['new A', 'new B'])
    expect(ids).toEqual(['100', '101'])
    expect(history.map((m) => m.content)).toEqual(['chat', 'new A', 'new B'])
  })

  it('sends fresh messages when nothing was posted yet', async () => {
    const { channel, history } = fakeChannel([])
    expect(await syncScheduleMessages(channel, [], ['A'])).toEqual(['100'])
    expect(history.map((m) => m.content)).toEqual(['A'])
  })
})

describe('syncScheduleMessages with replace', () => {
  it('sends the post fresh and deletes the old copy, even when it would fit', async () => {
    const { channel, history } = fakeChannel(['old A', 'old B', 'chat'])
    const ids = await syncScheduleMessages(channel, ['1', '2'], ['new A'], { replace: true })
    expect(ids).toEqual(['100'])
    expect(history.map((m) => m.content)).toEqual(['chat', 'new A'])
  })
})

it('keeps the current post when Discord cannot confirm whether it exists', async () => {
  const { channel, history } = fakeChannel(['original'])
  channel.messages.fetch = vi.fn().mockRejectedValue(new Error('Timed out'))
  await expect(syncScheduleMessages(channel, ['1'], ['replacement'])).rejects.toThrow('Timed out')
  expect(history.map(m => m.content)).toEqual(['original'])
})

it('removes a partial replacement and keeps the old post when the second send fails', async () => {
  const { channel, history } = fakeChannel(['original'])
  const send = channel.send
  channel.send = vi.fn().mockImplementationOnce(send).mockRejectedValueOnce(new Error('Send failed'))
  await expect(syncScheduleMessages(channel, ['1'], ['first', 'second'])).rejects.toThrow('Send failed')
  expect(history.map(m => m.content)).toEqual(['original'])
})

it('rejects stale sends and reminds the selected block even when labels match', async () => {
  const { getPayload } = await import('payload')
  const { ensureDiscordClient } = await import('@/discord/bot')
  const { postScrimReminder } = await import('@/discord/handlers/post-scrim-reminder')
  const { publishScheduleToDiscord } = await import('@/discord/handlers/publish-schedule')
  const send = vi.fn()
  vi.mocked(ensureDiscordClient).mockResolvedValue({ channels: { fetch: async () => ({ send }) } } as any)
  vi.mocked(getPayload).mockResolvedValue({
    findByID: async () => ({
      team: { discordThreads: { calendarThreadId: 'calendar', scheduleThreadId: 'schedule' } },
      schedule: {
        lastUpdated: 'v2',
        days: [{ date: 'Monday', enabled: true, blocks: ['First', 'Second'].map(id => ({
          id, time: '8 PM', activity: 'scrim', slots: [], scrim: { opponent: id },
        })) }],
      },
    }),
  } as any)
  expect((await publishScheduleToDiscord(1, 'v1')).success).toBe(false)
  expect((await postScrimReminder(1, 'Monday', '8 PM', 'v1', 'Second')).success).toBe(false)
  expect((await postScrimReminder(1, 'Monday', '8 PM', 'v2')).success).toBe(false)
  expect(send).not.toHaveBeenCalled()
  expect((await postScrimReminder(1, 'Monday', '8 PM', 'v2', 'Second')).success).toBe(true)
  expect(send.mock.calls[0][0].embeds[0].data.description).toContain('Second')
})

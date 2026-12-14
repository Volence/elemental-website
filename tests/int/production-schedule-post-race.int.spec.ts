import { beforeEach, describe, expect, it, vi } from 'vitest'

const channels = vi.hoisted(() => new Map<string, any>())

vi.mock('@/discord/bot', () => ({
  ensureDiscordClient: vi.fn(async () => ({ channels: { fetch: async (id: string) => channels.get(id) } })),
  getDiscordClient: vi.fn(() => ({})),
}))
vi.mock('payload', () => ({ getPayload: vi.fn() }))
vi.mock('@payload-config', () => ({ default: {} }))

import { getPayload } from 'payload'
import { postProductionSchedule, refreshProductionSchedule, runWeeklySchedulePostCheck } from '@/discord/services/productionSchedulePost'

const snowflakeAt = (ms: number, n = 0) => String(((BigInt(ms) - 1420070400000n) << 22n) + BigInt(n))

/** Discord with some latency, so overlapping writers really do overlap. */
function fakeChannel() {
  const history: Array<{ id: string; content: string }> = []
  let nextId = 0
  const toMessage = (entry: { id: string; content: string }) => ({
    id: entry.id,
    edit: async (next: any) => {
      entry.content = typeof next === 'string' ? next : next.content
      return toMessage(entry)
    },
    delete: async () => {
      history.splice(history.indexOf(entry), 1)
    },
  })
  return {
    history,
    send: async (next: any) => {
      await new Promise((r) => setTimeout(r, 5))
      const entry = { id: snowflakeAt(Date.now(), nextId++), content: typeof next === 'string' ? next : next.content }
      history.push(entry)
      return toMessage(entry)
    },
    messages: {
      fetch: async (id: string) => {
        const entry = history.find((m) => m.id === id)
        if (!entry) throw Object.assign(new Error('Unknown Message'), { code: 10008 })
        return toMessage(entry)
      },
    },
  }
}

function fakePayload() {
  const global: any = { scheduleStaffChannelId: 'staff', schedulePublicChannelId: 'public', schedulePost: {} }
  return {
    findGlobal: async () => structuredClone(global),
    updateGlobal: async ({ data }: any) => {
      global.schedulePost = data.schedulePost
    },
    find: async () => ({ docs: [] }),
  } as any
}

describe('postProductionSchedule', () => {
  beforeEach(() => {
    channels.clear()
    channels.set('staff', fakeChannel())
    channels.set('public', fakeChannel())
  })

  it.each(['new', 'update'] as const)('posts only the four previewed matches on %s and refresh', async (mode) => {
    const payload = fakePayload()
    vi.mocked(getPayload).mockResolvedValue(payload)
    const messageId = snowflakeAt(Date.now())
    await payload.updateGlobal({ data: { schedulePost: { staffMessageIds: messageId, matchIds: '9' } } })
    const rows = [9, 1, 2, 3, 4, 5].map(id => ({
      id, opponent: 'Rival ' + id,
      date: new Date(Date.now() + (id === 9 ? -35 : id) * 86400000).toISOString(),
      productionWorkflow: { coverageStatus: 'partial', includeInSchedule: true },
    }))
    payload.find = async ({ where }: any) => {
      const ids = where.and?.find((clause: any) => clause.id)?.id.in
      return { docs: rows.filter(row => ids ? ids.includes(row.id) : row.id !== 9 || where.or) }
    }
    await postProductionSchedule(payload, { mode, matchIds: [1, 2, 3, 4] })
    for (const step of ['manual', 'refresh']) {
      if (step === 'refresh') await refreshProductionSchedule()
      expect((await payload.findGlobal()).schedulePost.matchIds).toBe('1,2,3,4')
      for (const channel of channels.values()) {
        const text = channel.history.map((m: any) => m.content).join('')
        expect(text.match(/Rival \d/g)).toEqual(['Rival 1', 'Rival 2', 'Rival 3', 'Rival 4'])
      }
    }
  })

  it('updates a Sunday preview of the Monday schedule without reposting to either channel', async () => {
    const payload = fakePayload()
    vi.mocked(getPayload).mockResolvedValue(payload)
    const monday = new Date('2026-12-14T15:05:00Z')
    const sunday = Date.parse('2026-12-13T21:46:00Z')
    const row = {
      id: 7, date: '2026-12-14T19:00:00Z', opponent: 'Original',
      productionWorkflow: { coverageStatus: 'partial', includeInSchedule: true },
    }
    payload.find = async () => ({ docs: [row] })
    const clock = vi.spyOn(Date,'now').mockReturnValue(sunday)
    try {
      const original = await postProductionSchedule(payload,{mode:'new',week:'2026-12-14',matchIds:[7]})
      clock.mockReturnValue(monday.getTime())
      await runWeeklySchedulePostCheck(monday)
      for(const channel of channels.values()) expect(channel.history).toHaveLength(1)
      row.opponent = 'Updated'
      const updated = await postProductionSchedule(payload,{mode:'update',week:'2026-12-14',matchIds:[7]})
      expect(updated.updated).toBe(true)
      expect(updated.staffMessageIds).toEqual(original.staffMessageIds)
      expect(updated.publicMessageIds).toEqual(original.publicMessageIds)
      for(const channel of channels.values()) {
        expect(channel.history).toHaveLength(1)
        expect(channel.history[0].content).toContain('Updated')
      }
      expect((await payload.findGlobal()).schedulePost.week).toBe('2026-12-14')
    } finally {
      clock.mockRestore()
    }
  })

  it('keeps the automatic broadcast post inside the Eastern week even across DST', async () => {
    const payload = fakePayload()
    vi.mocked(getPayload).mockResolvedValue(payload)
    const now = new Date('2026-03-02T15:00:00Z')
    const messageId = snowflakeAt(now.getTime() - 7 * 86400000)
    await payload.updateGlobal({ data: { schedulePost: { staffMessageIds: messageId, matchIds: '9' } } })
    const matches = ['2026-03-09T03:59:00Z', '2026-03-09T04:00:00Z'].map((date, i) => ({
      date, id: i + 1, opponent: 'Rival ' + i,
      productionWorkflow: { coverageStatus: 'partial', includeInSchedule: true },
    }))
    payload.find = async ({ where }: any) => {
      const before = where.and.find((clause: any) => clause.date?.less_than)?.date.less_than
      return { docs: matches.filter(m => !before || Date.parse(m.date) < Date.parse(before)) }
    }
    await runWeeklySchedulePostCheck(now)
    expect((await payload.findGlobal()).schedulePost.matchIds).toBe('1')
  })

  it('refuses a checked match moved to another week after preview', async () => {
    const payload = fakePayload()
    payload.find = async () => ({ docs: [{
      date: '2035-01-09T19:30:00Z', id: 7, opponent: 'Rescheduled',
      productionWorkflow: { coverageStatus: 'partial', includeInSchedule: true },
    }] })
    await expect(postProductionSchedule(payload, {
      mode: 'update', matchIds: [7], week: '2035-01-01',
    })).rejects.toThrow(/week/)
    expect(channels.get('staff').history).toHaveLength(0)
    expect(channels.get('public').history).toHaveLength(0)
  })

  it('refuses a stale selection before sending either post', async () => {
    await expect(postProductionSchedule(fakePayload(), { mode: 'new', matchIds: [1] })).rejects.toThrow(/selection/i)
    expect(channels.get('staff').history).toHaveLength(0)
    expect(channels.get('public').history).toHaveLength(0)
  })

  it('never refreshes an earlier week while the next schedule is being prepared', async () => {
    const payload = fakePayload()
    vi.mocked(getPayload).mockResolvedValue(payload)
    const id = snowflakeAt(Date.now() - 35 * 86400000)
    channels.get('staff').history.push({ id, content: 'November' })
    await payload.updateGlobal({ data: { schedulePost: { staffMessageIds: id, matchIds: '9' } } })
    await refreshProductionSchedule()
    expect(channels.get('staff').history).toEqual([{ id, content: 'November' }])
    expect(channels.get('public').history).toHaveLength(0)
  })

  it('leaves one post in each channel when two writers overlap', async () => {
    const payload = fakePayload()
    await Promise.all([
      postProductionSchedule(payload, { mode: 'update' }),
      postProductionSchedule(payload, { mode: 'new' }),
    ])
    expect(channels.get('staff').history).toHaveLength(1)
    expect(channels.get('public').history).toHaveLength(1)
  })

  it('does not repeat the staff post when the public channel failed last time', async () => {
    const payload = fakePayload()
    const send = channels.get('public').send
    channels.get('public').send = async () => {
      throw new Error('Missing Permissions')
    }
    await expect(postProductionSchedule(payload, { mode: 'update' })).rejects.toThrow('Missing Permissions')
    channels.get('public').send = send
    await postProductionSchedule(payload, { mode: 'update' })
    expect(channels.get('staff').history).toHaveLength(1)
    expect(channels.get('public').history).toHaveLength(1)
  })

  it('keeps the earlier post for reference when a new week starts', async () => {
    const payload = fakePayload()
    const oldId = snowflakeAt(Date.now() - 3 * 24 * 60 * 60 * 1000)
    channels.get('staff').history.push({ id: oldId, content: 'last week' })
    channels.get('public').history.push({ id: oldId, content: 'last week' })
    await payload.updateGlobal({ data: { schedulePost: { staffMessageIds: oldId, publicMessageIds: oldId } } })
    await postProductionSchedule(payload, { mode: 'new' })
    expect(channels.get('staff').history).toHaveLength(2)
    expect(channels.get('public').history).toHaveLength(2)
  })

  it('does not stack copies when a new week follows a post from moments ago', async () => {
    const payload = fakePayload()
    await postProductionSchedule(payload, { mode: 'new' })
    await postProductionSchedule(payload, { mode: 'new' })
    expect(channels.get('staff').history).toHaveLength(1)
    expect(channels.get('public').history).toHaveLength(1)
  })
})

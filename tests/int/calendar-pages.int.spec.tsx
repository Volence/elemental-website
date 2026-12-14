import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useUnifiedCalendarData } from '@/components/UnifiedCalendar/useUnifiedCalendarData'
import { fetchAllDocs } from '@/admin-kit/fetchAll'

afterEach(() => vi.unstubAllGlobals())

it('keeps calendar events across pages even if another lane loses its connection', async () => {
  const startDate = new Date('2027-01-01T00:00:00Z')
  const endDate = new Date('2027-01-31T23:59:59.999Z')
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.startsWith('/api/tasks')) throw new TypeError('offline')
    if (url.startsWith('/api/matches')) return Response.json({ docs: [] })
    const page = Number(new URL(url, 'http://localhost').searchParams.get('page'))
    return Response.json({ docs: [{ id: page, title: 'Event ' + page, dateStart: startDate.toISOString() }], hasNextPage: page === 1 })
  }))
  const { result } = renderHook(() => useUnifiedCalendarData({ startDate, endDate }))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.error).toBeNull()
  expect(result.current.unavailable).toEqual(['tasks'])
  expect(result.current.items.map(item => item.title)).toEqual(['Event 1', 'Event 2'])
})

it('does not present partial or malformed collections as complete', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ docs: [1], hasNextPage: true }))
    .mockResolvedValueOnce(Response.json({})))
  await expect(fetchAllDocs('/api/test', { max: 1 })).rejects.toThrow()
  await expect(fetchAllDocs('/api/test')).rejects.toThrow()
})

it('keeps floating dates on the displayed day and drops adjacent padding', async () => {
  const startDate = new Date(2026, 11, 13)
  const endDate = new Date(2026, 11, 19, 23, 59)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json({
    docs: url.startsWith('/api/tasks') ? [
      { id: 1, dueDate: '2026-12-13T00:00:00.000Z' },
      { id: 2, dueDate: '2026-12-20T00:00:00.000Z' },
      { id: 3, dueDate: new Date(2026, 11, 15, 17, 45).toISOString() },
    ] : [],
  })))
  const { result } = renderHook(() => useUnifiedCalendarData({ startDate, endDate }))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.items.map(i => [i.date.getDate(), i.dateOnly])).toEqual([[13, true], [15, false]])
  expect(result.current.items[1].date.getHours()).toBe(17)
})

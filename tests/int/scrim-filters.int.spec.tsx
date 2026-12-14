import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useStats } from '@/components/ScrimShared/useStats'

afterEach(() => vi.unstubAllGlobals())

it('ignores late stats responses and lets a failed filter retry', async () => {
  let finish!: (value: Response) => void
  const pending = new Promise<Response>(resolve => { finish = resolve })
  const request = vi.fn().mockReturnValueOnce(pending)
    .mockResolvedValueOnce(Response.json({ error: 'Unavailable' }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ total: 42 }))
  vi.stubGlobal('fetch', request)
  const { result, rerender } = renderHook(url => useStats(url), { initialProps: '/old' })
  rerender('/new')
  expect(request.mock.calls[0][1].signal.aborted).toBe(true)
  await waitFor(() => expect(result.current.error).toBe('Unavailable'))
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.data).toEqual({ total: 42 }))
  await act(async () => finish(Response.json({ total: 7 })))
  expect(result.current.data).toEqual({ total: 42 })
  expect(result.current.error).toBeUndefined()
})

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { resolveAccess, serializeAccess } from '@/access/resolve'
import { useAccess } from '@/access/useAccess'
import ScrimAnalyticsDashboard from '@/components/ScrimAnalyticsDashboard'

let user: { id: number } | null = null
vi.mock('@payloadcms/ui', () => ({ useAuth: () => ({ user }) }))
vi.mock('@/components/ScrimAnalyticsTabs', () => ({ default: () => null }))
vi.mock('@/admin-kit', () => ({ DialogA11y: () => null }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  user = null
})

const permissions = (id: number, role = 'user') =>
  Response.json(serializeAccess(resolveAccess({ id, role }, [])))

it('never renders the previous account permissions while switching users or logging out', async () => {
  user = { id: 21 }
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(permissions(21, 'admin'))
    .mockResolvedValueOnce(permissions(22))
  vi.stubGlobal('fetch', fetcher)
  const view = renderHook(useAccess)
  await waitFor(() => expect(view.result.current.access?.isAdmin).toBe(true))
  user = { id: 22 }
  view.rerender()
  expect(view.result.current.access).toBeNull()
  await waitFor(() => expect(view.result.current.access?.personId).toBe(22))
  user = null
  view.rerender()
  expect(view.result.current.access).toBeNull()
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('shares one request, refreshes every mounted consumer, and ignores a late response', async () => {
  user = { id: 23 }
  let finish!: (r: Response) => void
  const first = new Promise<Response>((resolve) => {
    finish = resolve
  })
  const fetcher = vi.fn().mockReturnValueOnce(first).mockResolvedValueOnce(permissions(23))
  vi.stubGlobal('fetch', fetcher)
  const a = renderHook(useAccess)
  const b = renderHook(useAccess)
  expect(fetcher).toHaveBeenCalledTimes(1)
  act(() => a.result.current.refresh())
  await waitFor(() => expect(a.result.current.access?.isAdmin).toBe(false))
  await act(async () => {
    finish(permissions(23, 'admin'))
    await first
  })
  expect(b.result.current.access?.isAdmin).toBe(false)
  expect(a.result.current.access?.isAdmin).toBe(false)
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('rechecks stale permissions on focus and rejects a response for a different account', async () => {
  user = { id: 24 }
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValueOnce(permissions(24, 'admin')).mockResolvedValueOnce(permissions(25)),
  )
  const view = renderHook(useAccess)
  await waitFor(() => expect(view.result.current.access?.isAdmin).toBe(true))
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 16000)
  fireEvent.focus(window)
  await waitFor(() => expect(view.result.current.access).toBeNull())
})

it('distinguishes failed dashboard requests from empty scrims and retries', async () => {
  user = { id: 26 }
  let failed = true
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/access/me') return permissions(26)
    if (url === '/api/scrim-teams') return Response.json({ teams: [] })
    if (failed) return Response.json({ error: 'Unable to load matches' }, { status: 503 })
    return Response.json({ scrims: [] })
  })
  render(<ScrimAnalyticsDashboard />)
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('Unable to load matches')
  expect(screen.queryByText('No scrims in your scope yet')).toBeNull()
  failed = false
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('No scrims in your scope yet')).toBeTruthy()
})

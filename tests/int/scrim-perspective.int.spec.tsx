import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ScrimList from '@/components/ScrimList'
import ScrimDetail from '@/components/ScrimDetail'
import Dashboard from '@/components/ScrimAnalyticsDashboard'
import { resolveAccess } from '@/access/resolve'

let access = resolveAccess({ id: 7, teamAccess: [2] }, [])
vi.mock('@/access/useAccess', () => ({ useAccess: () => ({ access }) }))
vi.mock('@payloadcms/ui', () => ({ useAuth: () => ({ user: { id: 7 } }) }))
vi.mock('@/components/ScrimAnalyticsTabs', () => ({ default: () => null }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

const scrim = {
  id: 4,
  name: 'Practice',
  creatorEmail: 'coach@demo.test',
  date: '2026-12-01',
  teamName: 'Water',
  teamName2: 'Inferno',
  payloadTeamId: 1,
  payloadTeamId2: 2,
  mapCount: 3,
  maps: [
    { id: 1, mapDataId: 31, name: 'Dorado', result: 'loss', score: '2-3', opponent: 'Inferno' },
    { id: 2, mapDataId: 32, name: 'Numbani', result: 'draw', score: '1-1', opponent: 'Inferno' },
    { id: 3, mapDataId: null, name: 'Incomplete', result: null, score: null },
  ],
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})
const start = (teamAccess: number[], requested: string) => {
  access = resolveAccess({ id: 7, teamAccess }, [])
  window.history.replaceState({}, '', '/admin/scrim?scrimId=4' + requested)
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(url === '/api/scrim-teams' ? { teams: [] } : { scrims: [scrim] }),
  )
}
it.each([
  { teams: [2], requested: '' },
  { teams: [2], requested: '&teamId=1' },
  { teams: [1, 2], requested: '&teamId=2' },
])('opens the record from team two for $teams and "$requested"', async ({ teams, requested }) => {
  start(teams, requested)
  render(<ScrimDetail />)
  await screen.findByRole('heading', { name: 'Practice' })
  expect(screen.getByText('1W 0L 1D')).toBeTruthy()
  expect(screen.getByText('3-2')).toBeTruthy()
  expect(screen.getByText(/Inferno vs Water/)).toBeTruthy()
  expect(screen.getByRole('link', { name: /Inferno/ }).getAttribute('href')).toBe(
    '/admin/scrim-team?teamId=2',
  )
  expect(screen.queryByRole('link', { name: /Incomplete/ })).toBeNull()
})
it('keeps the primary record for a viewer with both teams and no selection', async () => {
  start([1, 2], '')
  render(<ScrimDetail />)
  expect(await screen.findByText('0W 1L 1D')).toBeTruthy()
  expect(screen.getByText('2-3')).toBeTruthy()
})
it('shows the same result and team in the dashboard link', async () => {
  start([2], '')
  render(<Dashboard />)
  const link = await screen.findByRole('link', { name: /Practice/ })
  expect(link.textContent).toContain('1W 0L')
  expect(link.getAttribute('href')).toBe('/admin/scrim?scrimId=4&teamId=2')
})

it('keeps the permitted side when opening a search result', async () => {
  start([2], '')
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(
      url === '/api/scrim-teams'
        ? { teams: [], total: 0 }
        : { scrims: [scrim], pagination: { total: 1, totalPages: 1 } },
    ),
  )
  render(<ScrimList />)
  fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'Practice' } })
  const link = await screen.findByRole('link', { name: /open/i })
  expect(link.getAttribute('href')).toBe('/admin/scrim?scrimId=4&teamId=2')
  expect(screen.queryByRole('link', { name: /Water/ })).toBeNull()
  expect(screen.getByText('Inferno')).toBeTruthy()
})

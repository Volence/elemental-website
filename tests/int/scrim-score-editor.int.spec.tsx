import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import ScrimMapDetail from '@/components/ScrimMapDetail'

vi.mock('@/admin-kit', () => ({ AdminTabs: () => null }))
vi.mock('@/components/ScrimAnalyticsTabs', () => ({ default: () => null }))
vi.mock('@/components/ScrimShared', () => ({
  useUrlParamState: (key: string, initial: string) => [key === 'mapId' ? '9' : initial],
  ScrimBreadcrumbs: () => null,
}))
vi.mock('@/components/MatchStats/PlayerStatsTable', () => ({ PlayerStatsTable: () => null }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('distinguishes missing scores from draws and keeps rejected score drafts open', async () => {
  window.history.replaceState({}, '', '?mapId=9')
  const send = vi.fn(async (url: string) => url.includes('score-override')
    ? Response.json({ error: 'Score change denied' }, { status: 403 })
    : Response.json({
      teams: { team1: 'First', team2: 'Second' }, players: [], calculatedStats: [], analysis: { ajaxes: [] },
      summary: { score: '—', canEditScore: true, matchTime: 300, team1Damage: 0, team2Damage: 0, team1Healing: 0, team2Healing: 0 },
    }))
  vi.stubGlobal('fetch', send)
  render(<ScrimMapDetail />)
  const edit = await screen.findByTitle('Edit score')
  expect(screen.queryByText('Draw')).toBeNull()
  expect(screen.queryByText(/Second healed more/)).toBeNull()
  fireEvent.click(edit)
  const [first, second] = screen.getAllByRole('spinbutton')
  fireEvent.click(screen.getByText('Save'))
  expect(send).toHaveBeenCalledTimes(1)
  fireEvent.change(first, { target: { value: '0' } })
  fireEvent.change(second, { target: { value: '2' } })
  fireEvent.click(screen.getByText('Save'))
  expect(await screen.findByText('Score change denied')).toBeTruthy()
  expect(screen.getByDisplayValue('2')).toBeTruthy()
})

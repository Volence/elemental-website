import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ScrimMapDetail from '@/components/ScrimMapDetail'
import ScrimTeamDetail from '@/components/ScrimTeamDetail'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: (url: string) => window.history.replaceState({}, '', url) }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}))
vi.mock('@/admin-kit', () => import('@/admin-kit/AdminTabs'))
vi.mock('@/components/ScrimAnalyticsTabs', () => ({ default: () => null }))
vi.mock('@/components/MatchStats/PlayerStatsTable', () => ({ PlayerStatsTable: () => null }))
vi.mock('@/lib/scrim-parser/heroIcons', () => ({
  loadHeroPortraits: async () => {},
  getHeroIconUrl: () => null,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
})

it('keeps the selected map through Compare and all other map tabs', async () => {
  window.history.replaceState({}, '', '/admin/scrim-map?mapId=91')
  const teams = { team1: 'First', team2: 'Second' }
  const fetchStats = vi.fn(async (url: string) => {
    if (url.endsWith('&tab=compare')) {
      const stats = {
        timePlayed: 300,
        eliminations: 4,
        deaths: 2,
        finalBlows: 2,
        soloKills: 0,
        heroDamage: 3400,
        healingDealt: 6100,
        ultimatesUsed: 1,
        damageBlocked: 0,
        damageTaken: 2200,
        criticalHits: 0,
        weaponAccuracy: 50,
      }
      return Response.json({
        teams,
        team1Players: [{ ...stats, name: 'Ari', hero: 'Juno' }],
        team2Players: [{ ...stats, name: 'Sam', hero: 'Ana' }],
      })
    }
    if (url === '/api/scrim-stats?mapId=91')
      return Response.json({
        mapName: 'Dorado',
        teams,
        players: [],
        calculatedStats: [],
        analysis: { ajaxes: [] },
        summary: {
          score: '2 - 1',
          matchTime: 300,
          team1Damage: 0,
          team2Damage: 0,
          team1Healing: 0,
          team2Healing: 0,
        },
      })
    // Leave other panels loading. Only their requests and the route matter here.
    return new Promise<Response>(() => {})
  })
  vi.stubGlobal('fetch', fetchStats)
  const view = render(<ScrimMapDetail />)
  await screen.findByRole('heading', { name: 'Dorado' })
  for (const name of ['Compare', 'Killfeed', 'Charts', 'Events', 'Replay', 'Overview']) {
    fireEvent.click(screen.getByRole('tab', { name }))
    expect(window.location.search).toBe(
      '?mapId=91' + (name === 'Overview' ? '' : '&tab=' + name.toLowerCase()),
    )
    view.rerender(<ScrimMapDetail />)
    expect(screen.getByRole('tab', { name, selected: true })).toBeTruthy()
    if (name === 'Compare') {
      expect(await screen.findAllByText('Healing Dealt')).toHaveLength(2)
      expect(screen.getAllByText('6.1k')).toHaveLength(2)
    }
    if (name !== 'Overview') {
      const url =
        name === 'Replay'
          ? '/api/scrim-positions?mapId=91'
          : '/api/scrim-stats?mapId=91&tab=' + name.toLowerCase()
      await waitFor(() => expect(fetchStats).toHaveBeenCalledWith(url))
    }
  }
  expect(screen.getByRole('link', { name: 'Back to Scrims' }).getAttribute('href')).toBe(
    '/admin/scrims',
  )
  expect(fetchStats.mock.calls.filter(([url]) => url === '/api/scrim-stats?mapId=91')).toHaveLength(
    1,
  )
})

it('keeps the team and nondefault date range while navigating team stats', async () => {
  window.history.replaceState({}, '', '/admin/scrim-team?teamId=7&range=last50')
  const fetchStats = vi.fn(async () =>
    Response.json({
      teamName: 'Alpha',
      confidence: { level: 'insufficient' },
      record: { wins: 0, losses: 0, draws: 0 },
      totalScrims: 0,
      totalMaps: 0,
      recentScrims: [],
      strengths: {},
      rolePerformance: [],
      teamfights: { totalFights: 0 },
      ultEconomy: { totalFights: 0 },
      roster: [],
      mapStats: [],
      playerMapMatrix: [],
      opponents: [],
      trends: { weeklyWinRates: [], streaks: {}, recentForm: [] },
      heroes: { roleBreakdown: { Tank: 0, Damage: 0, Support: 0 }, heroPool: [] },
    }),
  )
  vi.stubGlobal('fetch', fetchStats)
  const view = render(<ScrimTeamDetail />)
  await screen.findByRole('heading', { name: 'Alpha' })
  for (const name of [
    'Maps',
    'Roster',
    'Opponents',
    'Trends',
    'Heroes',
    'Teamfights',
    'Overview',
  ]) {
    fireEvent.click(screen.getByRole('tab', { name }))
    expect(window.location.search).toBe(
      '?teamId=7&range=last50' + (name === 'Overview' ? '' : '&tab=' + name.toLowerCase()),
    )
    view.rerender(<ScrimTeamDetail />)
    expect(screen.getByRole('tab', { name, selected: true })).toBeTruthy()
    expect(screen.getByDisplayValue('Last 50 maps')).toBeTruthy()
  }
  expect(fetchStats).toHaveBeenCalledTimes(1)
})

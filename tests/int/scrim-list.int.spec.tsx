import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ScrimList from '@/components/ScrimList'

vi.mock('@/access/useAccess', () => ({ useAccess: () => ({ access: null }) }))
vi.mock('@/admin-kit', () => ({ DialogA11y: () => null }))
vi.mock('@/components/ScrimAnalyticsTabs', () => ({ default: () => null }))
vi.mock('@/components/ScrimShared', () => ({ ScrimBreadcrumbs: () => null }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('keeps failed loads distinct from empty lists and retries', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Response.json({ teams: [], total: 0 })))
  render(<ScrimList />)
  fireEvent.click(await screen.findByText('Retry'))
  expect(await screen.findByText('No scrims uploaded yet')).toBeTruthy()
})

it('keeps restricted actions hidden and reports rejected renames and deletes', async () => {
  const scrim = { id: 1, name: 'Night 1', date: '2026-01-01', mapCount: 0, maps: [], creatorEmail: 'Fixture', canDelete: true, canRename: true }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH' || init?.method === 'DELETE') return Response.json({ error: 'Permission changed' }, { status: 403 })
    if (url.includes('scrim-teams')) return Response.json({ teams: [{ name: 'Alpha', teamId: 7, count: 2, lastPlayed: scrim.date }], total: 2 })
    if (url.includes('scrim-opponents')) return Response.json({ opponents: [] })
    return Response.json({ scrims: [scrim, { ...scrim, id: 2, name: 'Night 2', canDelete: false }], pagination: { totalPages: 1 } })
  })
  render(<ScrimList />)
  fireEvent.click(await screen.findByText('Alpha'))
  fireEvent.click(await screen.findByText('Night 1'))
  expect(screen.getAllByTitle('Delete scrim')).toHaveLength(1)
  fireEvent.click(screen.getByTitle('Rename opponent'))
  const input = screen.getByPlaceholderText('Type opponent name...')
  fireEvent.change(input, { target: { value: 'Bravo' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByText('Permission changed')).toBeTruthy()
  expect(screen.getByDisplayValue('Bravo')).toBeTruthy()
  fireEvent.click(screen.getByTitle('Delete scrim'))
  fireEvent.click(screen.getByRole('button', { name: 'Delete Scrim' }))
  expect(await screen.findByText('Permission changed')).toBeTruthy()
  expect(screen.getByText('Night 1')).toBeTruthy()
})

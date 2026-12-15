import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import TeamEditor from '@/components/TeamEditor'

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('id=1') }))
vi.mock('@/components/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/PersonEditor', () => ({ EDITOR_CSS: '', styles: {} }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('saves role changes without sending invalid blank selects or overwriting untouched substitutes', async () => {
  const team = {
    name: 'Inferno', region: null, scheduleTimezone: null,
    roster: [{ id: 'row1', person: { id: 2, name: 'Rocket' }, role: 'dps', lastScheduleRole: 'flex' }],
    subs: [{ person: { id: 3, name: 'Nubs' } }],
  }
  let saved: any
  const requests: string[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    requests.push(url)
    if (init?.method === 'PATCH') saved = JSON.parse(String(init.body))
    return Response.json(url.startsWith('/api/teams/') ? team : { docs: [] })
  })
  render(<TeamEditor />)
  const row = (await screen.findByText('Rocket')).closest('.person-row')!
  fireEvent.change(row.querySelector('select')!, { target: { value: 'support' } })
  fireEvent.click(screen.getByText('Save Changes'))
  await waitFor(() => expect(saved).toBeDefined())
  expect(Object.keys(saved).sort()).toEqual(['_editorBase', 'roster'])
  expect(saved._editorBase.roster).toEqual([{ person: 2, role: 'dps', id: 'row1' }])
  expect(saved.roster).toEqual([{ person: 2, role: 'support', id: 'row1' }])
  expect(saved).not.toHaveProperty('subs')
  await screen.findByText('Saved')
  const teamRequests = requests.filter(url => url.startsWith('/api/teams/'))
  expect(teamRequests).toHaveLength(2)
  for (const request of teamRequests) {
    expect(new URL(request, 'http://localhost').searchParams.get('populate[people][name]')).toBe('true')
  }
  expect(requests.filter(url => url.startsWith('/api/faceit-leagues'))).toHaveLength(1)
})

it('moves a substitute, requires an explicit role and keeps existing row identities', async () => {
  const team = {
    name: 'Inferno', roster: [{ id: 'one', person: { id: 2, name: 'Rocket' }, role: 'support' }],
    subs: [{ id: 'two', person: { id: 3, name: 'Nubs' } }], coCaptain: { id: 5, name: 'Moss' },
  }
  let saved: any
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') saved = JSON.parse(String(init.body))
    return Response.json(url.startsWith('/api/teams/') ? team : { docs: [] })
  })
  render(<TeamEditor />)
  fireEvent.click(await screen.findByRole('button', { name: 'Move Nubs to active players' }))
  fireEvent.click(screen.getByText('Save Changes'))
  expect(saved).toBeUndefined()
  expect(screen.getByRole('alert').textContent).toContain('Nubs')
  fireEvent.change(screen.getByLabelText('Role for Nubs'), { target: { value: 'tank' } })
  fireEvent.click(screen.getByLabelText('Remove Moss as co-captain'))
  fireEvent.click(screen.getByText('Save Changes'))
  await waitFor(() => expect(saved).toBeDefined())
  expect(saved.roster).toEqual([{ person: 2, role: 'support', id: 'one' }, { person: 3, role: 'tank' }])
  expect(saved.subs).toEqual([])
  expect(saved.coCaptain).toBeNull()
})

it('keeps unsaved roles on a save conflict and offers a reload', async () => {
  const team = { name: 'Inferno', roster: [{ id: 'one', person: { id: 2, name: 'Rocket' }, role: 'dps' }] }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => init?.method === 'PATCH'
    ? Response.json({ errors: [{ message: 'Roster changed elsewhere' }] }, { status: 409 })
    : Response.json(url.startsWith('/api/teams/') ? team : { docs: [] }))
  render(<TeamEditor />)
  fireEvent.change(await screen.findByLabelText('Role for Rocket'), { target: { value: 'tank' } })
  fireEvent.click(screen.getByText('Save Changes'))
  expect((await screen.findByRole('alert')).textContent).toContain('Roster changed elsewhere')
  expect((screen.getByLabelText('Role for Rocket') as HTMLSelectElement).value).toBe('tank')
  expect(screen.getByText('Reload team')).toBeTruthy()
})

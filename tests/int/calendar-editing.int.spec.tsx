import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CalendarEventEditorView } from '@/components/CalendarEventEditor'
import { InviteEditorView } from '@/components/InviteEditor'

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('id=1') }))
vi.mock('@/components/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }))
vi.mock('@/components/PersonEditor', () => ({ EDITOR_CSS: '', styles: {} }))

const start = '2027-01-05T00:00:37.000Z'
const end = '2027-01-05T02:00:39.000Z'
const doc = { id: 1, title: 'Watch party', dateStart: start, dateEnd: end, expiresAt: start, role: 'user' }
function setup(fail = false) {
  const save = vi.fn()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') save(JSON.parse(String(init.body)))
    if (url.startsWith('/api/teams')) return Response.json({ docs: [] })
    if (fail) return Response.json({ message: 'Unavailable' }, { status: 500 })
    return Response.json(doc)
  })
  return save
}

afterEach(() => {
  vi.unstubAllGlobals()
  cleanup()
})

it.each([CalendarEventEditorView, InviteEditorView])('blocks saving an unloaded record and supports retry in %s', async Editor => {
  setup(true)
  render(<Editor />)
  const retry = await screen.findByRole('button', { name: /retry/i })
  expect(screen.queryByText('Save Changes')).toBeNull()
  setup()
  fireEvent.click(retry)
  expect(await screen.findByText('Save Changes')).toBeTruthy()
})

it.each([CalendarEventEditorView, InviteEditorView])('keeps the original instant, including seconds, on unrelated edits in %s', async Editor => {
  const save = setup()
  const { container } = render(<Editor />)
  const button = await screen.findByText('Save Changes')
  const instant = new Date(start)
  const local = new Date(instant.getTime() - instant.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  expect(container.querySelector('input[type="datetime-local"]')).toHaveProperty('value', local)
  fireEvent.click(button)
  await waitFor(() => expect(save).toHaveBeenCalledOnce())
  expect(save.mock.calls[0][0]).toMatchObject(Editor === InviteEditorView ? { expiresAt: start } : { dateStart: start, dateEnd: end })
})

it('requires a start and refuses reversed intervals', async () => {
  const save = setup()
  render(<CalendarEventEditorView />)
  const button = await screen.findByText('Save Changes')
  const input = screen.getByLabelText(/Start/)
  fireEvent.change(input, { target: { value: '' } })
  fireEvent.click(button)
  expect(screen.getByRole('alert').textContent).toMatch(/start/i)
  fireEvent.change(input, { target: { value: '2027-02-01T12:00' } })
  fireEvent.click(button)
  expect(screen.getByRole('alert').textContent).toMatch(/end/i)
  expect(save).not.toHaveBeenCalled()
})

it('shows the event without write controls for read-only viewers', async () => {
  setup()
  render(<CalendarEventEditorView canEdit={false} />)
  const title = await screen.findByDisplayValue('Watch party')
  expect(title.matches(':disabled')).toBe(true)
  expect(screen.queryByText('Save Changes')).toBeNull()
  expect(screen.queryByLabelText('Delete event')).toBeNull()
})

import { expect, test } from '@playwright/test'

const env = process.env
const baseURL = env.E2E_BASE_URL || 'http://127.0.0.1:3000'
const ids = (env.E2E_ROSTER_PEOPLE || '').split(',').map(Number)
test.use({ baseURL, viewport: { width: 390, height: 844 } })
test.skip(!env.E2E_ROLE_PASSWORD || !env.E2E_MANAGER || !env.E2E_ADMIN_EMAIL ||
  ids.length !== 3 || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Local roster fixtures required')
test.setTimeout(120000)

test('manager edits a roster on mobile while another session updates the team', async ({ page, request }) => {
  const admin = await request.post('/api/people/login', {
    data: { email: env.E2E_ADMIN_EMAIL, password: env.E2E_ADMIN_PASSWORD || env.E2E_ROLE_PASSWORD },
  })
  expect(admin.ok()).toBeTruthy()
  const login = await page.request.post('/api/people/login', {
    data: { email: env.E2E_MANAGER, password: env.E2E_ROLE_PASSWORD },
  })
  const manager = (await login.json()).user.id
  const [starter, sub, extra] = ids
  const people = await Promise.all(ids.map(async id => (await (await request.get('/api/people/' + id)).json()).name))
  const slug = 'roster-check-' + Date.now()
  const created = await request.post('/api/teams', { data: {
    name: 'Roster Test', slug, manager: [{ person: manager }], region: 'NA', rating: 'FACEIT Intermediate',
    roster: [{ person: starter, role: 'tank', lastScheduleRole: 'tank' }],
    subs: [{ person: sub, lastScheduleRole: 'flex' }],
  } })
  expect(created.ok()).toBeTruthy()
  const team = (await created.json()).doc.id
  const url = '/api/teams/' + team + '?depth=0'
  const read = async () => (await request.get(url)).json()
  const patch = (data: object) => request.patch(url, { data })
  const save = page.getByRole('button', { name: 'Save Changes' })
  const role = (name: string) => page.getByLabel('Role for ' + name, { exact: true })
  try {
    await page.goto('/admin/edit-team?id=' + team)
    await expect(role(people[0])).toBeVisible({ timeout: 30000 })
    await expect(page.getByLabel('Delete team')).toHaveCount(0)
    await page.getByLabel('Move ' + people[0] + ' to substitutes').click()
    await page.getByLabel('Move ' + people[1] + ' to active players').click()
    await role(people[1]).selectOption('support')
    await page.getByText('+ Add Player', { exact: true }).click()
    const search = page.getByPlaceholder(/Find player by name/)
    await search.fill(people[0])
    await expect(page.getByText(/Already listed/)).toBeVisible({ timeout: 15000 })
    await search.fill(people[2])
    await page.getByRole('button', { name: people[2], exact: true }).click()
    await role(people[2]).selectOption('dps')
    await page.getByLabel('Move ' + people[2] + ' up', { exact: true }).click()
    await page.getByPlaceholder(/Find co-captain/).fill(people[1])
    await page.getByRole('button', { name: people[1], exact: true }).click()
    const original = await read()
    expect((await patch({ bio: 'Another editor', subs: [{ ...original.subs[0], lastScheduleRole: 'ms' }] })).ok()).toBeTruthy()
    await save.click()
    await expect(page.getByText('Saved', { exact: true })).toBeVisible()
    const edited = await read()
    expect(edited.bio).toBe('Another editor')
    expect(edited.coCaptain).toBe(sub)
    expect(edited.roster).toMatchObject([{ person: extra, role: 'dps' }, { person: sub, role: 'support', lastScheduleRole: 'ms' }])
    expect(edited.subs).toMatchObject([{ person: starter, lastScheduleRole: 'tank' }])
    expect((await patch({ subs: [{ person: sub }] })).status()).toBe(400)
    await page.reload()
    await expect(role(people[1])).toHaveValue('support')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    const publicPage = await page.context().newPage()
    await publicPage.goto('/teams/' + slug)
    const card = publicPage.locator('a[href*="/players/"]').filter({ hasText: people[1] }).locator('..')
    await expect(card.filter({ hasText: /support/i }).first()).toBeVisible()
    await role(people[1]).selectOption('tank')
    expect((await patch({ roster: edited.roster.map((r: object) => ({ ...r, role: 'dps' })) })).ok()).toBeTruthy()
    await save.click()
    await expect(page.locator('.team-actions [role=alert]')).toContainText('roster changed')
    await expect(role(people[1])).toHaveValue('tank')
    expect((await read()).roster[1].role).toBe('dps')
    await publicPage.reload()
    await expect(card.filter({ hasText: /dps/i }).first()).toBeVisible()

    // Two editors both loaded the same version. Exactly one can save its new order/roles.
    const latest = await read()
    const base = latest.roster.map(({ id, person, role }: { id: string; person: number; role: string }) => ({ id, person, role }))
    const writes = await Promise.all(['support', 'tank'].map(role =>
      patch({ roster: [{ ...base[0], role }, base[1]], _editorBase: { roster: base } })))
    expect(writes.map(r => r.status()).sort()).toEqual([200, 409])
    expect((await read()).roster[0].role).toBe(writes[0].ok() ? 'support' : 'tank')
    expect((await patch({ name: 'New Team Name', _editorBase: { name: latest.name } })).ok()).toBeTruthy()
    expect((await read()).slug).toBe(slug)

    // Batch validation must reject missing people, and permission changes
    // must take effect on the next request from an already-open editor.
    const editAsManager = (data: object) => page.request.patch(url, { data })
    expect((await editAsManager({ subs: [{ person: 2147483647 }] })).status()).toBe(400)
    expect((await read()).subs[0].person).toBe(starter)
    expect((await patch({ manager: [] })).ok()).toBeTruthy()
    expect((await editAsManager({ bio: 'No longer a manager' })).status()).toBe(403)
    expect((await read()).bio).toBe('Another editor')
  } finally {
    await request.delete(url)
  }
})

test('staff can create a team and save a second edit with its generated defaults', async ({ page }) => {
  const login = await page.request.post('/api/people/login', {
    data: { email: env.E2E_ADMIN_EMAIL, password: env.E2E_ADMIN_PASSWORD || env.E2E_ROLE_PASSWORD },
  })
  expect(login.ok()).toBeTruthy()
  const suffix = Date.now()
  await page.goto('/admin/edit-team')
  await page.getByLabel('Team name').fill('Roster Creation ' + suffix)
  await page.getByLabel('Region', { exact: true }).selectOption('NA')
  const created = page.waitForResponse(res => new URL(res.url()).pathname === '/api/teams' && res.request().method() === 'POST')
  await page.getByRole('button', { name: 'Create Team' }).click()
  const response = await created
  expect(response.ok()).toBeTruthy()
  const doc = (await (await page.request.get('/api/teams?where[name][equals]=Roster%20Creation%20' + suffix)).json()).docs[0]
  try {
    await page.waitForURL('**/admin/edit-team?id=' + doc.id)
    await expect(page.getByLabel('Team slug')).toHaveValue('roster-creation-' + suffix)
    await expect(page.getByLabel('Delete team')).toBeVisible()
    await page.getByLabel('Team bio').fill('Created locally')
    await page.getByRole('button', { name: 'Save Changes' }).click()
    await expect(page.getByText('Saved', { exact: true })).toBeVisible()
    const result = await (await page.request.get('/api/teams/' + doc.id + '?depth=0')).json()
    expect(result.scheduleBlocks).toHaveLength(3)
    expect(result.bio).toBe('Created locally')
    expect(result.slug).toEqual(doc.slug)
  } finally {
    await page.request.delete('/api/teams/' + doc.id)
  }
})

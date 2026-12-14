import { expect, test } from '@playwright/test'

const env = process.env
const baseURL = env.E2E_BASE_URL || 'http://127.0.0.1:3000'
test.use({ baseURL, viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' })
test.skip(
  !env.E2E_PRODUCTION_TEAM ||
    !env.E2E_ROLE_PASSWORD ||
    !env.E2E_CASTER ||
    !env.E2E_LEAD ||
    !env.E2E_ADMIN_EMAIL ||
    !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname),
  'Disposable production accounts only',
)
test.setTimeout(120000)

test('signup and assignment stay tied to one time, even across an edit, withdrawal and reschedule', async ({
  page,
  browser,
  request,
}) => {
  const dashboard = '/admin/globals/production-dashboard'
  const lead = await browser.newPage({ baseURL })
  const login = (client: typeof request, email: string, password = env.E2E_ROLE_PASSWORD) =>
    client.post('/api/people/login', { data: { email, password } })
  expect((await login(request, env.E2E_ADMIN_EMAIL!, env.E2E_ADMIN_PASSWORD)).ok()).toBeTruthy()
  expect((await login(lead.request, env.E2E_LEAD!)).ok()).toBeTruthy()
  const caster = await login(page.request, env.E2E_CASTER!)
  const { user } = await caster.json()
  const slotTime = '2035-01-02T19:30:00.000Z'
  const later = '2035-01-09T19:30:00.000Z'
  const ids: number[] = []
  const signup = '/api/production/staff-signup'
  const assignment = '/api/production/assignment'
  const read = async (id: number) =>
    (await (await request.get('/api/matches/' + id + '?depth=0')).json()).productionWorkflow
  const data = { matchIds: ids, slotTime, roles: { caster: true, casterStyle: 'color' } }
  const patch = async (id: number, changes: object) => {
    expect((await request.patch('/api/matches/' + id, { data: changes })).ok()).toBeTruthy()
  }
  try {
    for (const opponent of ['Signup Alpha', 'Signup Bravo']) {
      const created = await request.post('/api/matches', {
        data: {
          team1Type: 'internal',
          team1Internal: Number(env.E2E_PRODUCTION_TEAM),
          team2Type: 'external',
          team2External: opponent,
          date: slotTime,
          region: 'NA',
          league: 'Expert',
          status: 'scheduled',
        },
      })
      expect(created.ok()).toBeTruthy()
      ids.push((await created.json()).doc.id)
    }
    await patch(ids[1], { date: later })
    expect((await page.request.post(signup, { data })).status()).toBe(409)
    for (const id of ids) expect((await read(id)).casterSignups || []).toHaveLength(0)
    await patch(ids[1], { date: slotTime, status: 'cancelled' })
    expect((await page.request.post(signup, { data })).status()).toBe(409)
    expect((await read(ids[0])).casterSignups || []).toHaveLength(0)
    await patch(ids[1], { status: 'scheduled' })
    await lead.goto(dashboard + '?tab=weekly')
    const priority = lead.getByRole('combobox', { name: /Priority for .*Signup Alpha/ })
    await expect(priority).toBeVisible({ timeout: 30000 })
    const writes = await Promise.all([
      page.request.post(signup, { data }),
      lead.request.post(signup, { data: { ...data, roles: { producer: true } } }),
    ])
    expect(writes.every((r) => r.ok())).toBeTruthy()
    await priority.selectOption('high')
    await expect.poll(async () => (await read(ids[0])).priority).toBe('high')
    for (const id of ids) {
      const pw = await read(id)
      expect(pw.producerSignups).toHaveLength(1)
      expect(pw.casterSignups).toMatchObject([{ user: user.id, style: 'color' }])
    }
    const assign = () =>
      lead.request.post(assignment, {
        data: {
          matchId: ids[0],
          slotTime,
          userId: user.id,
          role: 'caster',
          action: 'assign',
          style: 'color',
        },
      })
    const withdraw = () =>
      page.request.delete(signup, { data: { matchIds: ids, slotTime, role: 'caster' } })
    expect((await withdraw()).ok()).toBeTruthy()
    expect((await assign()).status()).toBe(409)
    await page.goto(dashboard + '?tab=signups')
    const row = page.locator('tr').filter({ hasText: 'Signup Alpha' })
    await expect(row).toContainText('Signup Bravo', { timeout: 30000 })
    const weekFilter = page.getByLabel('Broadcast week (ET)')
    if (await weekFilter.count()) {
      await weekFilter.selectOption('2035-01-01')
      await expect(page.locator('.staff-signups-v2 tbody tr')).toHaveCount(1)
    }
    await row.getByRole('button', { name: 'Sign Up' }).click()
    const modal = page.getByRole('dialog')
    await expect(modal).toHaveAccessibleName(/2:30 PM EST/, { timeout: 3000 })
    const matches = modal.getByRole('button', { name: '2 matches in this slot' })
    await expect(modal.getByText(/Signup Bravo/)).toBeHidden()
    await matches.click()
    await expect(modal.getByText(/Signup Bravo/)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(row.getByRole('button', { name: 'Sign Up' })).toBeFocused()
    await row.getByRole('button', { name: 'Sign Up' }).click()
    await expect(matches).toHaveAttribute('aria-expanded', 'false')
    await expect(modal.getByRole('button', { name: 'Sign Up' })).toBeDisabled()
    await expect(modal.getByLabel('Casting style')).toHaveCount(0)
    await modal.getByRole('checkbox', { name: 'Caster' }).check()
    await modal.getByRole('checkbox', { name: 'Observer' }).check()
    await modal.getByLabel('Casting style').selectOption('color')
    await page.route(
      '**' + signup,
      (route) => route.fulfill({ status: 503, body: 'Temporary failure' }),
      { times: 1 },
    )
    await modal.getByRole('button', { name: 'Sign Up' }).click()
    await expect(modal.getByRole('alert')).toContainText('try again')
    await expect(modal.getByRole('checkbox', { name: 'Observer' })).toBeChecked()
    await expect(modal.getByLabel('Casting style')).toHaveValue('color')
    await modal.getByRole('button', { name: 'Sign Up' }).click()
    await expect(row).toContainText('Signed Up')
    await row.getByRole('button', { name: 'Edit roles' }).click()
    await expect(modal.getByLabel('Casting style')).toHaveValue('color')
    await modal.getByRole('checkbox', { name: 'Observer' }).uncheck()
    await modal.getByRole('button', { name: 'Save changes' }).click()
    await expect(modal).toHaveCount(0)
    for (const id of ids) expect((await read(id)).observerSignups || []).toHaveLength(0)

    await lead.goto(dashboard + '?tab=weekly&week=2035-01-01')
    const selectedRow = lead.locator('.pw-line').filter({ hasText: 'Signup Alpha' })
    await selectedRow.getByRole('button', { name: /Edit .*Signup Alpha/ }).click()
    await lead.getByLabel('Lobby URL or code').fill('DEMO42')
    await lead.getByRole('button', { name: 'Save changes' }).click()
    await expect(selectedRow).toContainText('Copy code')
    await selectedRow.getByRole('button', { name: 'Unstaffed' }).click()
    await expect(lead).toHaveURL(new RegExp('match=' + ids[0] + '(&|$)'))
    const card = lead.locator('.assignment-v2__match').filter({ hasText: 'Signup Alpha' })
    const volunteer = card.getByRole('button', { name: new RegExp(user.name) }).first()
    await expect(volunteer).toBeVisible({ timeout: 30000 })
    await volunteer.click()
    await expect.poll(async () => (await read(ids[0])).assignedCasters?.[0]?.user).toBe(user.id)
    await patch(ids[0], { productionWorkflow: { priority: 'medium' } })
    expect((await read(ids[0])).coverageStatus).toBe('partial')
    expect(
      (
        await lead.request.patch('/api/matches/' + ids[0], { data: { broadcastAiredAt: slotTime } })
      ).status(),
    ).toBe(400)
    expect((await withdraw()).status()).toBe(409)
    await page.reload()
    await expect(row).toContainText('Awaiting schedule')
    await patch(ids[1], {
      date: later,
      productionWorkflow: { assignedProducers: [user.id], includeInSchedule: true },
    })
    await lead.goto(dashboard + '?tab=schedule&week=2035-01-08')
    await expect(lead.getByLabel('Staff schedule preview')).toContainText('Signup Bravo', {
      timeout: 30000,
    })
    await lead.getByLabel('Broadcast week (ET)').selectOption('2035-01-01')
    const match = lead.locator('.schedule-builder__match').filter({ hasText: 'Signup Alpha' })
    await match.getByRole('checkbox').click({ timeout: 30000 })
    await expect(match.getByRole('checkbox')).toBeChecked({ timeout: 15000 })
    await expect(lead.getByLabel('Staff schedule preview')).toContainText(user.name)
    await lead.getByLabel('Filter by stream history').selectOption('Recent')
    await expect(lead.getByLabel('Staff schedule preview')).toContainText('Signup Alpha')
    await expect(lead.getByLabel('Staff schedule preview')).not.toContainText('Signup Bravo')
    await expect.poll(async () => (await read(ids[0])).includeInSchedule).toBe(true)
    await page.reload()
    await expect(row).toContainText('Assigned')
    await expect(
      page.locator('.staff-signups-v2__assignment-row').filter({ hasText: 'Signup Alpha' }),
    ).toContainText('Caster (color)')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await row.getByRole('button', { name: /View shift/ }).click()
    await expect(page.getByRole('heading', { name: 'My shifts' })).toBeVisible()
    await expect(page.locator('.pw-assign')).toContainText('DEMO42')
    expect(await page.getByRole('button', { name: 'Mark as aired' }).count()).toBe(0)
  } finally {
    for (const id of ids) await request.delete('/api/matches/' + id)
    await lead.close()
  }
})

test('broadcast confirmation is lead-only and updates both internal teams until undone', async ({
  page,
  request,
  browser,
}) => {
  const login = (client: typeof request, email: string) =>
    client.post('/api/people/login', { data: { email, password: env.E2E_ROLE_PASSWORD } })
  expect((await login(page.request, env.E2E_LEAD!)).ok()).toBeTruthy()
  const { user } = await (await login(request, env.E2E_CASTER!)).json()
  const rotation = '/api/production/rotation'
  const history = async () =>
    (await (await page.request.get(rotation)).json()).teams as { id: number; total: number }[]
  const before = await history()
  const ids = before.slice(0, 2).map((t) => t.id)
  test.skip(ids.length < 2, 'Requires two active teams')
  const admin = await browser.newContext({ baseURL })
  try {
    expect(
      (
        await admin.request.post('/api/people/login', {
          data: {
            email: env.E2E_ADMIN_EMAIL,
            password: env.E2E_ADMIN_PASSWORD || env.E2E_ROLE_PASSWORD,
          },
        })
      ).ok(),
    ).toBeTruthy()
    const date = '2024-02-07T23:00:00.000Z'
    const fixture = {
      team1Type: 'internal',
      team1Internal: ids[0],
      team2Type: 'internal',
      team2Internal: ids[1],
      date,
      region: 'NA',
      league: 'Expert',
      status: 'complete',
      productionWorkflow: { includeInSchedule: true, assignedObservers: [user.id] },
    }
    const created = await admin.request.post('/api/matches', { data: fixture })
    expect(created.ok()).toBeTruthy()
    const { doc } = await created.json()
    const endpoint = '/api/matches/' + doc.id
    let laterId: number | undefined
    try {
      const later = await admin.request.post('/api/matches', {
        data: {
          ...fixture,
          date: '2024-02-08T23:00:00.000Z',
          productionWorkflow: { includeInSchedule: true },
        },
      })
      expect(later.ok()).toBeTruthy()
      laterId = (await later.json()).doc.id
      expect((await request.get(rotation)).status()).toBe(403)
      expect((await request.patch(endpoint, { data: { broadcastAiredAt: date } })).status()).toBe(
        403,
      )
      const shifts = await (await request.get('/api/production/show-day?week=2024-02-05')).json()
      expect(shifts.shifts).toContainEqual(expect.objectContaining({ id: doc.id }))
      expect(shifts.shifts).not.toContainEqual(expect.objectContaining({ id: laterId }))
      const leadShifts = await (
        await page.request.get('/api/production/show-day?week=2024-02-05')
      ).json()
      const ordered = leadShifts.shifts
        .map((m: { id: number }) => m.id)
        .filter((id: number) => id === doc.id || id === laterId)
      expect(ordered).toEqual([doc.id, laterId])
      await page.goto(
        '/admin/globals/production-dashboard?tab=show&week=2024-02-05&match=' + doc.id,
      )
      await page.getByRole('button', { name: 'Mark as aired' }).click()
      const undo = page.getByRole('button', { name: 'Undo aired confirmation' })
      await expect(undo).toBeVisible()
      const counts = (teams: typeof before) =>
        ids.map((id) => teams.find((t) => t.id === id)!.total)
      expect(counts(await history())).toEqual(counts(before).map((count) => count + 1))
      await undo.click()
      await expect(page.getByRole('button', { name: 'Mark as aired' })).toBeVisible()
      expect(counts(await history())).toEqual(counts(before))
    } finally {
      if (laterId) await admin.request.delete('/api/matches/' + laterId)
      await admin.request.delete(endpoint)
    }
  } finally {
    await admin.close()
  }
})

test('retiring a team removes its imported season from production without deleting matches or blocking another team in the slot', async ({
  page,
  request,
}) => {
  const login = async (client: typeof request, email: string, password = env.E2E_ROLE_PASSWORD) =>
    expect(
      (await client.post('/api/people/login', { data: { email, password } })).ok(),
    ).toBeTruthy()
  await login(request, env.E2E_ADMIN_EMAIL!, env.E2E_ADMIN_PASSWORD)
  await login(page.request, env.E2E_LEAD!)
  const create = async (collection: string, data: object) => {
    const res = await request.post('/api/' + collection, { data })
    expect(res.ok()).toBeTruthy()
    return (await res.json()).doc.id as number
  }
  const name = 'Retired ' + Date.now()
  const team = await create('teams', { name, region: 'EMEA', active: true, faceitEnabled: false })
  const ids: number[] = []
  const date = '2035-01-02T19:30:00.000Z'
  const workflow = {
    includeInSchedule: true,
    assignedObservers: [(await (await page.request.get('/api/access/me')).json()).personId],
  }
  const add = async (changes: object) => {
    const id = await create('matches', {
      team1Type: 'internal',
      team1Internal: team,
      team2Type: 'external',
      team2External: 'Visitors',
      date,
      region: 'EMEA',
      league: 'Expert',
      status: 'scheduled',
      ...changes,
    })
    ids.push(id)
    return id
  }
  const visible = async (url: string, key = 'docs') => {
    const response = await page.request.get(url)
    expect(response.ok()).toBeTruthy()
    const rows = (await response.json())[key]
    return rows
      .map((row: { id: number }) => row.id)
      .filter((id: number) => ids.includes(id))
      .sort((a: number, b: number) => a - b)
  }
  const included = async () =>
    (await (await page.request.get('/api/production/schedule-post')).json()).matchIds.filter(
      (id: number) => ids.includes(id),
    )
  const setTeam = async (changes: object) =>
    expect((await request.patch('/api/teams/' + team, { data: changes })).ok()).toBeTruthy()
  const signup = '/api/production/matches-with-signups'
  const list =
    '/api/matches?productionOnly=true&limit=100&depth=0&where[date][greater_than_equal]=2034-01-01'
  try {
    const first = await add({
      productionWorkflow: workflow,
      syncedFromFaceit: true,
      faceitMatchId: 'test-' + team,
    })
    const later = await add({ team1Internal: null, team, date: '2035-03-20T19:30:00.000Z' })
    const other = await add({ team1Internal: Number(env.E2E_PRODUCTION_TEAM) })
    const secondSide = await add({
      team1Internal: Number(env.E2E_PRODUCTION_TEAM),
      team2Type: 'internal',
      team2Internal: team,
    })
    const played = await add({ status: 'complete', date: '2034-04-04T19:30:00.000Z' })
    expect(await visible(signup)).toEqual([first, later, other, secondSide])
    expect(await included()).toEqual([first])
    await setTeam({ active: false, faceitEnabled: true })
    expect(await visible(signup)).toEqual([first, later, other, secondSide])
    await setTeam({ faceitEnabled: false })
    expect(await visible(signup)).toEqual([other])
    expect(await visible(list)).toEqual([other, played])
    expect(await included()).toEqual([])
    expect(await visible('/api/production/show-day?week=2035-01-01', 'shifts')).toEqual([])
    await page.goto('/admin/globals/production-dashboard')
    await expect(page.getByRole('heading', { name: 'Weekly View' })).toBeVisible({ timeout: 30000 })
    await expect(page.locator('.pw-panel')).toContainText('Visitors', { timeout: 20000 })
    await expect(page.locator('.pw-panel')).not.toContainText(name)
    const volunteer = async (id: number) =>
      page.request.post('/api/production/staff-signup', {
        data: { matchId: id, slotTime: date, roles: { producer: true } },
      })
    expect((await volunteer(first)).status()).toBe(409)
    expect((await volunteer(other)).ok()).toBeTruthy()
    const stored = await (await request.get('/api/matches/' + first + '?depth=0')).json()
    expect(stored.status).toBe('scheduled')
    expect(stored.productionWorkflow.producerSignups ?? []).toHaveLength(0)
    await setTeam({ active: true })
    expect(await visible(signup)).toEqual([first, later, other, secondSide])
  } finally {
    for (const id of ids) await request.delete('/api/matches/' + id)
    await request.delete('/api/teams/' + team)
  }
})

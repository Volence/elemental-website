import { expect, test } from '@playwright/test'

const env = process.env
const baseURL = env.E2E_BASE_URL || 'http://127.0.0.1:3000'
const emails = env.E2E_SCHEDULE_PLAYERS?.split(',') || []
test.use({ baseURL })
test.skip(!env.E2E_ROLE_PASSWORD || !env.E2E_SCHEDULE_ADMIN || !env.E2E_TEAM_SLUG || emails.length < 3 ||
  !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Requires disposable local team accounts')

test('concurrent votes, manager edits and stale lineup saves', async ({ playwright, page }) => {
  test.setTimeout(90000)
  const slug = '/api/schedule/' + env.E2E_TEAM_SLUG
  async function login(email: string) {
    const client = await playwright.request.newContext({ baseURL })
    const login = await client.post('/api/people/login', { data: { email, password: env.E2E_ROLE_PASSWORD } })
    expect(login.ok()).toBeTruthy()
    const { user } = await login.json()
    return { client, discordId: user.discordId, id: String(user.id), name: user.name }
  }
  const manager = page.request
  const signedIn = await manager.post('/api/people/login', { data: { email: env.E2E_SCHEDULE_ADMIN, password: env.E2E_ROLE_PASSWORD } })
  expect(signedIn.ok()).toBeTruthy()
  const players = await Promise.all(emails.map(login))
  const { team } = await (await manager.get(slug)).json()
  const day = '2035-01-01'
  const create = await manager.post('/api/discord-polls', { data: {
    team: team.id, pollName: 'Concurrent availability', scheduleType: 'calendar', status: 'active',
    dateRange: { start: day, end: '2035-01-07' },
    timeSlots: [{ id: 'early', label: '6-8 PM', startTime: '18:00', endTime: '20:00' }],
  } })
  expect(create.ok()).toBeTruthy()
  const calendarId = (await create.json()).doc.id
  const path = '/api/discord-polls/' + calendarId
  const read = async () => (await manager.get(path + '?depth=0')).json()
  const vote = (i: number, selections: object) => players[i].client.patch('/api/availability/' + calendarId, { data: { selections } })
  const role = (i: number) => manager.patch(slug, { data: {
    action: 'updateRole', discordId: players[i].discordId, calendarId, scheduleStatus: 'tryout',
  } })
  const save = (expectedLastUpdated: string | null, expectedAvailability?: string) => manager.patch(slug, { data: {
    action: 'saveSchedule', calendarId, expectedLastUpdated, expectedAvailability,
    schedule: { days: [{ date: 'Monday Jan 1', isoDate: day, enabled: true, blocks: [
      { id: 'first', startTime: '18:00', time: '6-8 PM', slots: [{ role: 'Tank', playerId: players[0].id }] },
    ] }] },
  } })
  try {
    expect((await role(0)).ok()).toBeTruthy()
    expect((await vote(1, {})).ok()).toBeTruthy()
    expect((await read()).responseCount).toBe(1)
    const selections = { [day]: { '18:00': 'available' } }
    const writes = await Promise.all([...players.map((_, i) => vote(i, selections)), role(1)])
    expect(writes.every(r => r.ok())).toBeTruthy()
    const poll = await read()
    expect(poll.responseCount).toBe(players.length)
    players.forEach(({ discordId }, i) => {
      expect(poll.responses).toContainEqual(expect.objectContaining({
        discordId, selections, ...(i < 2 && { scheduleStatus: 'tryout' }),
      }))
    })
    expect((await vote(0, { '2035-01-08': { '18:00': 'available' } })).status()).toBe(400)
    expect((await vote(0, { [day]: { '23:00': 'maybe' } })).status()).toBe(400)
    expect((await vote(0, { [day]: { '18:00': 'invalid' } })).status()).toBe(400)
    expect((await save(null, '[]')).status()).toBe(409)
    const saves = await Promise.all([save(null), save(null)])
    expect(saves.map(r => r.status()).sort()).toEqual([200, 409])
    expect((await read()).schedule.responseSnapshot[players[0].discordId]).toEqual(selections)
    const leave = await players[1].client.post('/api/absences', { data: { teamId: team.id, startDate: day, endDate: day } })
    expect(leave.ok()).toBeTruthy()
    const absenceId = (await leave.json()).absence.id
    try {
      await page.goto('/admin/collections/discord-polls/' + calendarId)
      await page.getByRole('button', { name: /^Assign Tank/ }).first().click({ timeout: 45000 })
      const choices = page.locator('.se-grid__dropdown-scroll')
      await expect(choices).toContainText(players[0].name)
      await expect(choices).not.toContainText(players[1].name)
      await expect(choices).toContainText(players[2].name)
    } finally {
      await players[1].client.delete('/api/absences?id=' + absenceId)
    }
    expect((await manager.patch(path, { data: { status: 'closed' } })).ok()).toBeTruthy()
    expect((await vote(0, {})).ok()).toBeFalsy()
    expect((await role(0)).ok()).toBeFalsy()
    expect((await save(null)).ok()).toBeFalsy()
  } finally {
    await manager.delete(path)
    await Promise.all(players.map(p => p.client.dispose()))
  }
})

test('mobile availability survives tab switches, a cancelled week switch and a failed clear', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const login = await page.request.post('/api/people/login', { data: { email: emails[0], password: env.E2E_ROLE_PASSWORD } })
  expect(login.ok()).toBeTruthy()
  await page.goto('/schedule/' + env.E2E_TEAM_SLUG + '?tab=availability')
  const slot = page.locator('.avail-voting__cell[aria-disabled=false]').first()
  await expect(slot).toBeVisible({ timeout: 30000 })
  await slot.click()
  const expected = await slot.getAttribute('aria-label')
  await page.getByPlaceholder(/I put maybe/).fill('Please confirm Thursday')
  await page.locator('.schedule-page__tab').filter({ hasText: 'Calendar' }).click()
  await page.locator('.schedule-page__tab').filter({ hasText: 'Availability' }).click()
  await expect(slot).toHaveAttribute('aria-label', expected!)
  await expect(page.getByPlaceholder(/I put maybe/)).toHaveValue('Please confirm Thursday')
  const otherWeek = page.locator('.schedule-page__week-btn:not(.schedule-page__week-btn--active)')
  if (await otherWeek.count()) {
    const prompt = page.waitForEvent('dialog')
    const switching = otherWeek.click()
    const dialog = await prompt
    expect(dialog.message()).toContain('availability')
    await dialog.dismiss()
    await switching
    await expect(slot).toHaveAttribute('aria-label', expected!)
  }
  await page.route('**/api/availability/*', route => route.fulfill({ status: 409, json: { error: 'Calendar closed' } }))
  await page.getByRole('button', { name: 'Not Available This Week' }).click()
  await expect(page.getByText('Calendar closed')).toBeVisible()
  await expect(slot).toHaveAttribute('aria-label', expected!)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

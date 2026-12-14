import { test, expect, type Browser, type Page } from '@playwright/test'

const env = process.env
const baseURL = env.E2E_BASE_URL || 'http://127.0.0.1:3000'
test.skip(!env.E2E_ROLE_PASSWORD || !env.E2E_DEPARTMENT_FIXTURES || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname), 'Disposable department fixtures only')
test.setTimeout(120000)

async function openAs(browser: Browser, email: string) {
  const context = await browser.newContext({ baseURL, timezoneId: 'America/New_York', viewport: { width: 390, height: 844 } })
  const login = await context.request.post('/api/people/login', { data: { email, password: env.E2E_ROLE_PASSWORD } })
  expect(login.ok()).toBe(true)
  const page = await context.newPage()
  page.setDefaultTimeout(25000)
  return page
}

async function saveTask(page: Page) {
  const save = page.waitForResponse(r => r.url().includes('/api/tasks') && ['POST','PATCH'].includes(r.request().method()))
  await page.locator('.workboard-modal__btn--primary').click()
  const response = await save
  expect(response.ok()).toBe(true)
  await expect(page.locator('.workboard-modal')).toHaveCount(0)
  return (await response.json()).doc
}

test('Social can collect a graphic on its own board and reuse the file in a draft', async ({ browser }) => {
  const social = await openAs(browser, env.E2E_SOCIAL!)
  const graphics = await openAs(browser, env.E2E_GRAPHICS!)
  const board = '/admin/globals/social-media-settings?tab=workboard'
  const title = 'Inferno promo ' + Date.now()
  try {
    await social.goto(board)
    await social.getByRole('button', { name: 'Request from' }).click()
    await social.getByRole('menuitem', { name: 'Graphics' }).click()
    await social.getByPlaceholder('What needs to be done?').fill(title)
    await social.getByLabel(env.E2E_DESIGNER_NAME!, { exact: true }).check()
    await social.getByLabel('Due date', { exact: true }).fill('2026-12-13')
    const request = await saveTask(social)
    expect(request.department).toBe('graphics')
    await graphics.goto('/admin/collections/graphics-anchor?task=' + request.id)
    const modal = graphics.locator('.workboard-modal')
    await expect(modal.getByPlaceholder('What needs to be done?')).toHaveValue(title)
    await modal.locator('select').first().selectOption('complete')
    await modal.locator('input[type=file]').setInputFiles({
      name: 'dept-fixture-' + request.id + '.svg', mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="12"/></svg>'),
    })
    await expect(modal.locator('.workboard-modal__attachment-name')).toHaveCount(1)
    const completed = await saveTask(graphics)
    await social.getByRole('button', { name: 'Refresh', exact: true }).click()
    await social.getByRole('button', { name: /Outgoing Requests/ }).click()
    await expect(social.locator('.workboard__outgoing-item').filter({ hasText: title })).toContainText('Complete')
    await social.goto(board + '&task=' + request.id)
    await expect(social.locator('.workboard-modal__attachment-name')).toHaveCount(1)
    await social.getByRole('button', { name: 'Plan social post' }).click()
    const draft = await saveTask(social)
    expect(draft.department).toBe('social-media')
    expect(draft.status).toBe('backlog')
    expect(draft.assignedTo).toHaveLength(0)
    expect(draft.attachments[0].file.id).toBe(completed.attachments[0].file.id)
    await social.reload()
    await expect(social.locator('.task-item__title').filter({ hasText: title })).toBeVisible()
  } finally {
    await social.context().close()
    await graphics.context().close()
  }
})

test('an event reschedule reaches the player with start and end times, then disappears on deletion', async ({ browser }) => {
  const staff = await openAs(browser, env.E2E_EVENTS!)
  const player = await openAs(browser, env.E2E_PLAYER!)
  const title = 'Team workshop ' + Date.now()
  try {
    await staff.goto('/admin/edit-event')
    await staff.getByLabel('Event title').fill(title)
    await staff.locator('#event-start').fill('2026-12-16T18:00')
    await staff.locator('#event-end').fill('2026-12-16T21:00')
    const discord = staff.getByRole('switch', { name: /Discord/ })
    if (await discord.getAttribute('aria-checked') === 'true') await discord.click()
    await staff.getByRole('button', { name: 'Create Event' }).click()
    await staff.waitForURL(/edit-event\?id=/)
    await expect(staff.locator('#event-start')).toHaveValue('2026-12-16T18:00', { timeout: 20000 })
    await staff.locator('#event-start').fill('2026-12-16T19:00')
    await staff.getByRole('button', { name: 'Save Changes' }).click()
    await expect(staff.getByText('Saved!', { exact: true })).toBeVisible()
    await player.goto('/admin/calendar?date=2026-12-16')
    await player.getByTitle(title, { exact: true }).click()
    const detail = player.getByRole('dialog')
    await expect(detail).toContainText('7:00 PM')
    await expect(detail).toContainText('9:00 PM')
    await staff.getByRole('button', { name: 'Delete event' }).click()
    await staff.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click()
    await staff.waitForURL(/calendar-events$/)
    await player.reload()
    await expect(player.getByText(/Dec 13.*Dec 19/).first()).toBeVisible()
    await expect(player.getByTitle(title, { exact: true })).toHaveCount(0)
  } finally {
    await staff.context().close()
    await player.context().close()
  }
})

test('linked Events tasks preserve duration and Discord settings when moved and can be unpublished', async ({ browser }) => {
  const staff = await openAs(browser, env.E2E_EVENTS!)
  const api = staff.request
  try {
    const create = await api.post('/api/tasks?depth=0', { data: {
      department: 'events', title: 'Fixture workshop', dueDate: '2026-12-15T19:30:00Z', addToGlobalCalendar: true,
    } })
    expect(create.ok()).toBe(true)
    const { doc } = await create.json()
    expect(doc.linkedCalendarEvent).toBeTruthy()
    const event = '/api/global-calendar-events/' + doc.linkedCalendarEvent
    const task = '/api/tasks/' + doc.id
    expect((await api.patch(event, { data: { dateEnd: '2026-12-15T20:30:00Z', publishToDiscord: false } })).ok()).toBe(true)
    expect((await api.patch(task, { data: { dueDate: '2026-12-16T20:30:00Z' } })).ok()).toBe(true)
    expect(await (await api.get(event)).json()).toMatchObject({ dateEnd: '2026-12-16T21:30:00.000Z', publishToDiscord: false })
    expect((await api.patch(task, { data: { dueDate: null } })).status()).toBe(400)
    const unpublish = await api.patch(task, { data: { dueDate: null, addToGlobalCalendar: false } })
    expect((await unpublish.json()).doc.linkedCalendarEvent).toBeNull()
    expect((await api.get(event)).status()).toBe(404)
  } finally {
    await staff.context().close()
  }
})

function supportLog() {
  const stat = (side: string, name: string, hero: string) =>
    `player_stat,600,1,${side},${name},${hero},3,2,1,1000,0,900,0,0,0,500,0,0,0,1,1,0,0,0,0,0,0,5,50,40,30,2,100,80,20,0,0,0,80,120`
  const lines = [
    'match_start,0,Numbani,Hybrid,Visitors,Home',
    stat('Visitors', 'Opponent', 'Ana'),
    stat('Home', 'NewAlias', 'Juno'),
    stat('Home', 'NewAlias', 'Doctrine'),
    'healing,10,Home,NewAlias,Juno,Home,Friend,Ashe,Primary Fire,75,False',
    'healing,320,Home,NewAlias,Doctrine,Home,Friend,Ashe,Primary Fire,125,False',
  ]
  return { name: 'support.txt', mimeType: 'text/plain', buffer: Buffer.from(lines.map(line => '[00:10:00],' + line).join('\n')) }
}

test('a coach can switch sides, link a player and open the imported scrim', async ({ browser }) => {
  const coach = await openAs(browser, env.E2E_COACH!)
  try {
    await coach.goto('/admin/scrim-upload')
    await expect(coach.locator('.scrim-upload__dropdown-trigger')).toHaveText(env.E2E_TEAM_NAME!, { timeout: 20000 })
    await expect(coach.getByText('Scrim for a team outside the org')).toHaveCount(0)
    const title = 'Coach test ' + Date.now()
    await coach.getByPlaceholder(/Team Neon - Week/).fill(title)
    await coach.locator('#scrimDate').fill('2026-12-13')
    await coach.locator('.scrim-upload input[type=file]').setInputFiles(supportLog())
    await coach.getByRole('button', { name: /Preview & Map/ }).click()
    await coach.locator('.scrim-upload__person-trigger').click()
    await coach.locator('.scrim-upload__menu-item').filter({ hasText: env.E2E_ROSTER_NAME! }).first().click()
    await coach.getByRole('button', { name: 'Home', exact: true }).click()
    await expect(coach.locator('.scrim-upload__mapping-summary')).toContainText('0 of 1')
    await expect(coach.getByPlaceholder('Type opponent name...')).toHaveValue('Visitors')
    await coach.locator('.scrim-upload__person-trigger').click()
    await coach.locator('.scrim-upload__menu-item').filter({ hasText: env.E2E_ROSTER_NAME! }).first().click()
    await expect(coach.locator('.scrim-upload__mapping-summary')).toContainText('1 of 1')
    await coach.getByRole('button', { name: /Confirm & Upload/ }).click()
    const duplicate = coach.getByRole('button', { name: 'Upload anyway' })
    const review = coach.getByRole('link', { name: 'Review ' + title, exact: false })
    await duplicate.or(review).waitFor()
    if (await duplicate.isVisible()) await duplicate.click()
    await review.click()
    await expect(coach.locator('body')).toContainText('Numbani', { timeout: 20000 })
    await expect(coach.locator('body')).toContainText(title)
    await expect(coach.locator('body')).toContainText('Dec 13, 2026')
    const response = await coach.request.get('/api/player-stats?player=NewAlias')
    expect(response.ok()).toBe(true)
    const { heroPool } = await response.json()
    for (const [name, amount] of [['Juno', 75], ['Doctrine', 125]] as const) {
      const hero = heroPool.find((h: { hero: string }) => h.hero === name)
      expect(hero.healingRecoveredMaps).toBeGreaterThan(0)
      expect(hero.totalHealing).toBe(hero.healingRecoveredMaps * amount)
    }
  } finally {
    await coach.context().close()
  }
})

test('a long title fits the phone month grid and moving the post keeps its time', async ({ browser }) => {
  const social = await openAs(browser, env.E2E_SOCIAL!)
  const title = 'Season opener ' + 'LongTitle'.repeat(9) + Date.now()
  try {
    await social.goto('/admin/globals/social-media-settings?tab=calendar')
    const dueDate = await social.evaluate(() => {
      const d = new Date()
      d.setDate(d.getDate() - d.getDay() + 2)
      d.setHours(15, 30, 0, 0)
      return d.toISOString()
    })
    const response = await social.request.post('/api/tasks', { data: { department: 'social-media', title, dueDate } })
    expect(response.ok()).toBe(true)
    const { doc } = await response.json()
    await social.reload()
    await social.getByRole('button', { name: 'Month', exact: true }).click()
    const days = social.locator('.calendar-month-day')
    await expect(days).toHaveCount(42, { timeout: 20000 })
    const grid = social.locator('.calendar-month-grid')
    const visible = await grid.evaluate(el => Array.from(el.children).every(day => {
      const slot = day.getBoundingClientRect()
      return slot.left >= 0 && slot.right <= window.innerWidth && slot.width > 0
    }))
    expect(visible).toBe(true)
    const day = days.filter({ hasText: title })
    await day.locator('.calendar-month-day__compact').click()
    const card = social.locator('.calendar-post-card').filter({ hasText: title })
    await expect(card).toBeVisible()
    await social.setViewportSize({ width: 1440, height: 950 })
    await social.reload()
    await expect(card).toBeVisible({ timeout: 20000 })
    const saved = social.waitForResponse(r => r.request().method() === 'PATCH' && r.url().endsWith('/tasks/' + doc.id))
    await card.dragTo(social.locator('.calendar-day').nth(3).locator('.calendar-day__header'))
    expect((await saved).ok()).toBe(true)
    await social.reload()
    await expect(social.locator('.calendar-day').nth(3).locator('.calendar-post-card').filter({ hasText: title })).toContainText('3:30 PM', { timeout: 15000 })
  } finally {
    await social.context().close()
  }
})

import { expect, test, type Page } from '@playwright/test'

// Opt in with disposable local accounts. The caster starts without an assignment or
// signup for the named slot. Include a cancelled match on the same future schedule.
const env = process.env
const baseURL = env.E2E_BASE_URL || 'http://127.0.0.1:3000'
const production = '/admin/globals/production-dashboard'
test.use({ baseURL, viewport: { width: 390, height: 844 } })
test.skip(!env.E2E_ROLE_PASSWORD || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Local role fixtures required')

async function login(page: Page, email?: string) {
  test.skip(!email, 'Missing role fixture')
  test.setTimeout(90000)
  const response = await page.request.post('/api/people/login', { data: { email, password: env.E2E_ROLE_PASSWORD } })
  expect(response.ok()).toBeTruthy()
}

test('a mobile caster can see, save and withdraw availability', async ({ page }) => {
  test.skip(!env.E2E_SIGNUP_MATCH || !env.E2E_CANCELLED_MATCH)
  await login(page, env.E2E_CASTER)
  await page.goto(production)
  const row = page.locator('tr').filter({ hasText: env.E2E_SIGNUP_MATCH! })
  const signup = row.getByRole('button', { name: 'Sign Up' })
  await expect(signup).toBeVisible({ timeout: 30000 })
  await expect(page.getByText(env.E2E_CANCELLED_MATCH!)).toHaveCount(0)
  const box = await signup.boundingBox()
  expect(box!.x + box!.width).toBeLessThanOrEqual(390)
  await signup.click()
  const modal = page.getByRole('dialog')
  await modal.getByRole('checkbox', { name: 'Caster' }).check()
  await modal.locator('select').selectOption('color')
  await modal.getByRole('button', { name: 'Sign Up' }).click()
  await expect(row).toContainText('Signed Up')
  await page.reload()
  await expect(page.getByText('Caster (color)', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Remove Caster/ }).click()
  await expect(signup).toBeVisible()
})

test('a production lead can assign without seeing staff-only controls', async ({ page }) => {
  await login(page, env.E2E_LEAD)
  await page.goto(production)
  await expect(page.getByRole('heading', { name: 'Weekly View' })).toBeVisible({ timeout: 30000 })
  if (!await page.getByText('Assignment', { exact: true }).isVisible()) await page.getByText('More ▾').click()
  await expect(page.getByText('Assignment', { exact: true })).toBeVisible()
  await expect(page.getByText(/^(Bulk Create|Add Match|Sync|Generate This Week)$/)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('a player sees no team management shortcuts', async ({ page }) => {
  await login(page, env.E2E_PLAYER)
  await page.goto('/admin')
  await expect(page.getByText('My tasks', { exact: true })).toBeVisible({ timeout: 30000 })
  await expect(page.locator('a[href="/admin/teams"], a[href="/admin/schedules"], a[href="/admin/collections/identity-claims"]')).toHaveCount(0)
})

test('a team manager can identify their team and open its schedule', async ({ page }) => {
  test.skip(!env.E2E_TEAM_NAME)
  await login(page, env.E2E_MANAGER)
  await page.goto('/admin')
  const areas = page.locator('.dash__areas-card')
  await expect(areas.locator('a[href*="scrim-team?teamId="]')).toContainText(env.E2E_TEAM_NAME!, { timeout: 30000 })
  await areas.getByText('Schedules', { exact: true }).click()
  await expect(page.locator('tbody')).toContainText(env.E2E_TEAM_NAME!)
  await page.locator('tbody tr').first().click()
  await expect(page).toHaveURL(/discord-polls\/\d+/)
})

// A generic roster has two separate seats for each of DPS and Support.
test('a manager can turn off a day and recover the same lineup and time', async ({ page }) => {
  test.skip(!env.E2E_GENERIC_SCHEDULE, 'A saved generic week with Monday enabled is required')
  await login(page, env.E2E_MANAGER)
  await page.goto('/admin/collections/discord-polls/' + env.E2E_GENERIC_SCHEDULE)
  const day = page.locator('.schedule-editor__day-picker button').first()
  const time = page.locator('.se-grid__time-input').first()
  const dps = page.getByRole('button', { name: /^Assign DPS [12] on/ })
  await expect(dps).toHaveCount(2, { timeout: 30000 })
  await expect(dps.first()).not.toHaveText(/^\d+$/)
  const names = await dps.allTextContents()
  expect(names[0]).not.toEqual(names[1])
  await time.fill('Custom time')
  await day.click()
  await expect(time).toHaveCount(0)
  await day.click()
  await expect(time).toHaveValue('Custom time')
  await expect(dps).toHaveText(names)
  await expect(page.locator('.schedule-editor__footer')).toContainText('Unsaved changes')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('a player can open availability and only managers get Build', async ({ page }) => {
  test.skip(!env.E2E_TEAM_SLUG)
  await login(page, env.E2E_PLAYER)
  await page.goto('/schedule/' + env.E2E_TEAM_SLUG + '?tab=availability')
  await expect(page.getByText('Save Availability', { exact: true })).toBeVisible({ timeout: 30000 })
  await expect(page.getByText('Build', { exact: true })).toHaveCount(0)
  const slot = page.locator('[role="button"][aria-label$=": unavailable"]').first()
  await slot.click()
  await expect(page.locator('[role="button"][aria-label$=": available"]').first()).toBeVisible()
})

test('a manager can review the public builder without losing a hidden day', async ({ page }) => {
  test.skip(!env.E2E_TEAM_SLUG)
  await login(page, env.E2E_MANAGER)
  await page.goto('/schedule/' + env.E2E_TEAM_SLUG + '?tab=build')
  const days = page.locator('.build-tab__days button')
  await expect(days).toHaveCount(7, { timeout: 30000 })
  const first = days.first()
  const initial = await first.getAttribute('aria-pressed')
  await first.click()
  await expect(first).toHaveAttribute('aria-pressed', String(initial !== 'true'))
  await first.click()
  await expect(first).toHaveAttribute('aria-pressed', initial!)
  await expect(page.getByText(/Could not load the opponent list/)).toHaveCount(0)
})

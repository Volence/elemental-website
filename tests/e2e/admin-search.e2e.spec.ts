import { expect, test } from '@playwright/test'

test('schedule search leaves space for both icons at mobile and desktop sizes', async ({ page }) => {
  const { E2E_ADMIN_EMAIL: email, E2E_ADMIN_PASSWORD: password } = process.env
  test.skip(!email || !password, 'Requires the local admin fixture')
  const base = process.env.E2E_BASE_URL || 'http://localhost:3000'
  const auth = await page.request.post(`${base}/api/people/login`, { data: { email, password } })
  expect(auth.ok()).toBe(true)
  await page.goto(`${base}/admin/schedules`)
  const input = page.getByRole('searchbox', { name: 'Search schedules' })
  const clear = page.getByRole('button', { name: 'Clear search' })
  await expect(input).toBeVisible()
  for (const width of [390, 1300]) {
    await page.setViewportSize({ width, height: 854 })
    for (const value of ['', 'Inferno']) {
      await input.fill(value)
      if (value) await expect(clear).toBeVisible()
      const gaps = await input.evaluate(el => {
        const rect = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        const icon = el.parentElement!.querySelector('.kit-search__icon')!.getBoundingClientRect()
        const button = el.parentElement!.querySelector('.kit-search__clear')?.getBoundingClientRect()
        return {
          left: rect.left + parseFloat(style.paddingLeft) - icon.right,
          right: button && button.left - rect.right + parseFloat(style.paddingRight),
        }
      })
      expect(gaps.left).toBeGreaterThanOrEqual(4)
      if (value) expect(gaps.right).toBeGreaterThanOrEqual(4)
    }
    await clear.click()
    await expect(input).toHaveValue('')
    await expect(input).toBeFocused()
  }
})

test('calendar list reads later API pages and resets pagination when filtering', async ({ page }) => {
  const { E2E_ADMIN_EMAIL: email, E2E_ADMIN_PASSWORD: password } = process.env
  test.skip(!email || !password, 'Requires the local admin fixture')
  const base = process.env.E2E_BASE_URL || 'http://localhost:3000'
  expect((await page.request.post(`${base}/api/people/login`, { data: { email, password } })).ok()).toBe(true)
  await page.route('**/api/global-calendar-events?**', async route => {
    const next = new URL(route.request().url()).searchParams.get('page') === '2'
    const docs = Array.from({ length: next ? 1 : 60 }, (_, index) => {
      const id = next ? 61 : index + 1
      return { id, title: `Fixture ${id}`, dateStart: new Date(Date.UTC(2099, 0, id)).toISOString() }
    })
    await route.fulfill({ json: { docs, hasNextPage: !next } })
  })
  await page.setViewportSize({ width: 390, height: 840 })
  await page.goto(`${base}/admin/calendar-events`)
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect(page.getByText('Fixture 61', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/page=2/)
  await page.getByRole('searchbox', { name: 'Search events' }).fill('Fixture 31')
  await expect(page.getByText('Fixture 31', { exact: true })).toBeVisible()
  await expect(page).not.toHaveURL(/page=2/)
  await expect(page.getByRole('button', { name: 'Next page' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('mobile scrim rows keep the team name tappable and opponent actions in view', async ({ page }) => {
  const { E2E_ADMIN_EMAIL: email, E2E_ADMIN_PASSWORD: password } = process.env
  test.skip(!email || !password, 'Requires the local admin fixture')
  const base = process.env.E2E_BASE_URL || 'http://localhost:3000'
  expect((await page.request.post(`${base}/api/people/login`, { data: { email, password } })).ok()).toBe(true)
  const date = '2026-12-10T19:00:00Z'
  await page.route('**/api/scrim-teams', route => route.fulfill({ json: {
    teams: [{ teamId: 7, name: 'Inferno', count: 1, lastPlayed: date }], total: 1,
  } }))
  await page.route('**/api/scrims?**', route => route.fulfill({ json: {
    scrims: [{ id: 1, name: 'Practice', date, creatorEmail: 'Example', canRename: true, canDelete: true, maps: [], mapCount: 0 }],
    pagination: { totalPages: 1 },
  } }))
  await page.route('**/api/scrim-opponents?**', route => route.fulfill({ json: { opponents: [] } }))
  await page.setViewportSize({ width: 320, height: 840 })
  await page.goto(`${base}/admin/scrims`)
  await page.getByRole('button', { name: 'Inferno', exact: true }).click()
  await page.getByRole('button', { name: 'Practice', exact: true }).click()
  await page.getByTitle('Rename opponent').click()
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 840 })
    for (const name of ['Save', 'Cancel']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
    }
  }
})

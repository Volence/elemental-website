import { test, expect } from '@playwright/test'

test('homepage identifies Elemental', async ({ page }) => {
  await page.goto(process.env.E2E_BASE_URL || 'http://localhost:3000')
  await expect(page).toHaveTitle(/Elemental \(ELMT\)/)
  await expect(page.getByRole('heading', { level: 1, name: 'ELEMENTAL' })).toBeVisible()
})

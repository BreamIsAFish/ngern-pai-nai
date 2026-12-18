import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-06T05:00:00.000Z'))
})

test('root and /v1 render the old home without requesting v2 chunks', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => requests.push(new URL(request.url()).pathname))

  for (const route of ['/', '/v1/']) {
    await page.goto(route)
    await expect(page.locator('.dashboard-header')).toBeVisible()
    expect(requests.some(path => path.includes('/src/v2/'))).toBe(false)
  }
})

test('v2 renders its home without requesting v1 chunks', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => requests.push(new URL(request.url()).pathname))
  await page.goto('/v2/')

  await expect(page.locator('.account-carousel')).toBeVisible()
  expect(requests.some(path => path.includes('/src/v1/'))).toBe(false)
})

test('visual QA routes select their matching version', async ({ page }) => {
  for (const route of ['/visual-qa', '/v1/visual-qa']) {
    await page.goto(route)
    await expect(page.getByRole('heading', { name: 'Reference and Playwright captures' })).toBeVisible()
  }

  await page.goto('/v2/visual-qa')
  await expect(page.getByRole('heading', { name: 'Reference and Playwright captures' })).toBeVisible()
})

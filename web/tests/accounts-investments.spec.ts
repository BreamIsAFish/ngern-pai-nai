import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-20T12:00:00.000Z'))
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
})

test('selects accounts from the snap carousel', async ({ page }) => {
  const cards = page.locator('.account-card[data-account]')
  const initialTotals = await page.locator('.ledger-totals').innerText()
  await expect(cards.first()).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Select Dime' }).click()
  await expect(page.getByRole('button', { name: 'Select Dime' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.account-dots button.active')).toHaveCount(1)
  await expect(page.locator('.ledger-totals')).not.toHaveText(initialTotals)
  await expect(page.locator('.account-ledger')).toContainText('No entries this month.')
})

test('saves a KBank to Dime holding transfer and shows its investment activity', async ({ page }) => {
  await page.getByRole('button', { name: 'Add entry' }).click()
  await page.getByRole('button', { name: 'Holding', exact: true }).click()
  await expect(page.getByLabel('From account')).toHaveValue('kbank')
  await expect(page.getByLabel('To account')).toHaveValue('dime')
  await page.getByLabel('From quantity').fill('3500')
  await page.getByLabel('To quantity').fill('100')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Moved to investments')).toBeVisible()
  await page.getByRole('button', { name: 'Investments', exact: true }).click()
  await expect(page.locator('.activity-list button[data-leg-count="2"]').filter({ hasText: '2026-09-20' })).toBeVisible()
})

test('shows an add leg as an adjustment and updates the FX price', async ({ page }) => {
  await page.getByRole('button', { name: 'Select Dime' }).click()
  await page.getByRole('button', { name: 'Add entry' }).click()
  await page.getByRole('button', { name: 'Holding', exact: true }).click()
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByLabel('Add quantity').fill('2')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Adjustment')).toBeVisible()
  await page.getByRole('button', { name: 'Profit', exact: true }).click()
  const fx = page.getByRole('textbox', { name: 'USD/THB' })
  await fx.fill('35.5')
  await page.getByRole('button', { name: 'Update prices', exact: true }).click()
  await expect(fx).toHaveValue('')
})

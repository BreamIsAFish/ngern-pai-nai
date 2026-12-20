import { expect, test } from '@playwright/test'

test('opens an account page from a Home account card', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-20T05:00:00.000Z'))
  await page.setViewportSize({ width: 402, height: 874 })
  await page.goto('/')
  await page.addStyleTag({ content: '.vc-switch, #__vconsole { display: none !important; }' })

  await page.locator('.account-card[data-account="dime"]').click()
  await expect(page.getByRole('heading', { name: 'Dime', exact: true })).toBeVisible()
  await expect(page.locator('.account-detail-total')).toContainText('฿')
  await expect(page.getByRole('region', { name: 'Holdings' })).toContainText('NVDA')
  await expect(page.getByRole('region', { name: 'Holdings' })).toContainText('share')
  await expect(page.getByRole('region', { name: 'Holdings' })).toContainText('$')
  await expect(page.getByRole('region', { name: 'Holdings' })).toContainText('1 Dec')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.locator('.account-carousel')).toBeVisible()
})

import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-20T12:00:00.000Z'))
})

test('edits an expense into a transfer and excludes it from Home and Summary totals', async ({ page }) => {
  await page.goto('/')
  await page.addStyleTag({ content: '.vc-switch, #__vconsole { display: none !important; }' })
  await expect(page.locator('.account-ledger-row')).toHaveCount(4)
  await expect(page.locator('.ledger-totals')).toContainText('฿185')
  await page.getByRole('button', { name: /Food Lunch with May/ }).click()

  const form = page.locator('.transaction-screen')
  await expect(form.locator('.entry-header')).toContainText('Edit entry')
  await form.getByRole('button', { name: 'Transfer', exact: true }).click()
  await form.getByLabel('Destination').fill('Savings account')
  await form.getByRole('button', { name: 'Save', exact: true }).click()

  const moved = page.locator('.account-ledger-row').filter({ hasText: 'Savings account' })
  await expect(form).toBeHidden()
  await expect(moved).toHaveCount(1)
  await expect(moved).toContainText('Not counted')
  await expect(page.locator('.ledger-totals')).toContainText('฿65')
  await expect(moved).toHaveClass(/muted/)

  await page.getByRole('button', { name: 'Summary', exact: true }).click()
  await expect(page.getByRole('img', { name: 'expense total 65', exact: true })).toBeVisible()
})

test('receipt entries remain editable after scanning', async ({ page }) => {
  await page.goto('/')
  await page.addStyleTag({ content: '.vc-switch, #__vconsole { display: none !important; }' })
  await page.getByRole('button', { name: 'Scan receipt' }).click()
  await page.getByRole('button', { name: /เลือกจากคลังรูปภาพ/ }).click()
  const results = page.getByRole('dialog', { name: 'ผลการสแกนใบเสร็จ' })
  await expect(results.getByText(/เพิ่มแล้ว 2/)).toBeVisible()
  await results.getByRole('button', { name: 'แก้ไข' }).first().click()
  await expect(page.locator('.transaction-screen').getByLabel('Amount')).toHaveValue('245')
})

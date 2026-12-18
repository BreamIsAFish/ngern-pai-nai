import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-06T06:00:00.000Z'))
  await page.goto('/v2/')
  await page.addStyleTag({ content: '.vc-switch, #__vconsole { display: none !important; }' })
})

test('imports gallery receipts into a chosen holding and opens one for editing', async ({ page }) => {
  await page.getByRole('button', { name: 'Scan receipt' }).click()
  await expect(page.getByRole('dialog', { name: 'สแกนใบเสร็จ' })).toBeVisible()
  await page.getByRole('button', { name: /เลือกจากคลังรูปภาพ/ }).click()

  const results = page.getByRole('dialog', { name: 'ผลการสแกนใบเสร็จ' })
  await expect(results.getByRole('button', { name: 'Save receipts' })).toBeDisabled()
  await results.getByLabel('Save to account').selectOption('kbank')
  await results.getByLabel('Save to holding').selectOption('kbank-cash-thb')
  await results.getByRole('button', { name: 'Save receipts' }).click()
  await expect(results.getByText('เพิ่มแล้ว', { exact: true })).toHaveCount(2)
  await expect(results.getByText(/เพิ่มแล้ว 2/)).toBeVisible()

  await results.getByRole('button', { name: 'แก้ไข' }).first().click()
  const form = page.getByRole('dialog', { name: 'Edit transaction' })
  await expect(form.getByLabel('Remove from quantity')).toHaveValue('245')
  await expect(form.getByPlaceholder('ชื่อร้าน')).toHaveValue('ร้านตัวอย่าง')
  await expect(form.getByPlaceholder('เลขที่รายการ')).toHaveValue('TX-receipt-1')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toBeHidden()
  await expect(results).toBeVisible()
})

test('shows imported uncategorized expenses in the summary', async ({ page }) => {
  await page.getByRole('button', { name: 'Scan receipt' }).click()
  await page.getByRole('button', { name: /เลือกจากคลังรูปภาพ/ }).click()

  const results = page.getByRole('dialog', { name: 'ผลการสแกนใบเสร็จ' })
  await results.getByLabel('Save to account').selectOption('kbank')
  await results.getByLabel('Save to holding').selectOption('kbank-cash-thb')
  await results.getByRole('button', { name: 'Save receipts' }).click()
  await expect(results.getByText(/เพิ่มแล้ว 2/)).toBeVisible()
  await results.getByRole('button', { name: 'เสร็จสิ้น' }).click()
  await page.getByRole('button', { name: 'Summary' }).click()

  await expect(page.locator('.breakdown').getByRole('button', { name: /^Uncategorized, 2 entries/ })).toBeVisible()
})

test('saves and displays multiple tags on an entry', async ({ page }) => {
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('button', { name: /Manage tags/ }).click()
  for (const name of ['Trip', 'Weekend']) {
    await page.getByRole('button', { name: 'Add tag' }).click()
    await page.locator('.tag-editor').getByRole('textbox').fill(name)
    await page.locator('.tag-editor').getByRole('button', { name: 'Save tag' }).click()
  }
  await page.getByRole('button', { name: 'Back' }).click()
  await page.getByRole('button', { name: 'Add entry' }).click()

  const form = page.getByRole('dialog', { name: 'Add transaction' })
  await form.getByLabel('Remove from quantity').fill('25')
  await form.getByRole('button', { name: 'Food', exact: true }).click()
  await form.getByRole('button', { name: '#Trip' }).click()
  await form.getByRole('button', { name: '#Weekend' }).click()
  await expect(form.getByRole('button', { name: '#Trip' })).toHaveAttribute('aria-pressed', 'true')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Home', exact: true }).click()

  await expect(page.locator('.activity-row').filter({ hasText: '#Trip #Weekend' }).first()).toBeVisible()
})

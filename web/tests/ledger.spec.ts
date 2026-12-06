import { expect, test, type Page } from '@playwright/test'

// The mock bridge holds the same sample data the Settings loader writes (Oct–Dec 2026).
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-06T05:00:00.000Z'))
  await page.setViewportSize({ width: 402, height: 874 })
  await page.goto('/')
  await page.addStyleTag({ content: '.vc-switch, #__vconsole { display: none !important; }' })
})

const selectCard = (page: Page, name: string) => page.locator('.account-dots').getByRole('button', { name, exact: true }).click()
const card = (page: Page, id: string) => page.locator(`.account-card[data-account="${id}"]`)
const openAdd = async (page: Page) => { await page.getByRole('button', { name: 'Add entry' }).click(); return page.getByRole('dialog', { name: 'Add transaction' }) }
const save = (form: ReturnType<Page['getByRole']>) => form.getByRole('button', { name: 'Save', exact: true }).click()

test('the selected card is the one in the middle and Activity follows it', async ({ page }) => {
  await selectCard(page, 'Dime')
  await expect(card(page, 'dime')).toHaveAttribute('aria-pressed', 'true')
  await expect(async () => {
    const box = await card(page, 'dime').boundingBox()
    expect(Math.abs(box!.x + box!.width / 2 - 201)).toBeLessThan(4)
  }).toPass()
  await expect(page.locator('.ledger-totals')).toContainText('Moved in')
  await page.getByRole('tab', { name: 'Profit' }).click()
  await page.getByRole('tab', { name: 'Activity' }).click()
  await expect(card(page, 'dime')).toHaveAttribute('aria-pressed', 'true')
})

test('a card in a past month shows the balance at the end of that month', async ({ page }) => {
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(card(page, 'kbank')).toContainText('฿37,190')
  await expect(card(page, 'kbank')).toContainText('+฿37,190 this month')
  await expect(card(page, 'truemoney')).toContainText('฿1,535')
})

test('a Remove with no category shows as Uncategorized and counts in Spent', async ({ page }) => {
  await selectCard(page, 'KBank')
  const form = await openAdd(page)
  await form.getByLabel('Remove from amount').fill('250')
  await form.getByLabel('Note').fill('Snacks')
  await save(form)
  await expect(form).toBeHidden()
  const row = page.locator('.activity-row').filter({ hasText: 'Snacks' })
  await expect(row).toContainText('Uncategorized')
  await expect(row).toContainText('−฿250')
  await expect(page.locator('.ledger-totals')).toContainText('Spent฿250')
  await page.getByRole('button', { name: 'Summary' }).click()
  await expect(page.getByRole('button', { name: /^Uncategorized, 1 entry, ฿250/ })).toBeVisible()
})

test('an Add with the Adjustment category does not count as income', async ({ page }) => {
  await selectCard(page, 'KBank')
  const form = await openAdd(page)
  await form.getByRole('tab', { name: 'Add', exact: true }).click()
  await form.getByLabel('Add to amount').fill('500')
  await form.getByRole('button', { name: 'Adjustment' }).click()
  await save(form)
  await expect(page.locator('.activity-row').filter({ hasText: 'Adjustment' })).toContainText('+฿500')
  await expect(page.locator('.ledger-totals')).toContainText('Income฿0')
  await expect(card(page, 'kbank')).toContainText('+฿500 this month')
})

test('a Move from KBank to Dime fills the dollars from the rate and saves both sides', async ({ page }) => {
  await selectCard(page, 'KBank')
  const form = await openAdd(page)
  await form.getByRole('tab', { name: 'Move', exact: true }).click()
  await form.getByLabel('From amount').fill('3420')
  await form.getByLabel('To account').selectOption('dime')
  await expect(form.getByLabel('To rate')).toHaveValue('34.2')
  await expect(form.getByLabel('To amount')).toHaveValue('100')
  await expect(form.locator('.rate-line')).toHaveText('1 USD = 34.20 THB')
  await form.getByLabel('To amount').fill('95')
  await expect(form.getByLabel('To rate')).toHaveValue('36')
  await form.getByLabel('To amount').fill('100')
  await save(form)
  await expect(form).toBeHidden()
  await expect(page.locator('.activity-row').filter({ hasText: 'KBank → Dime' }).first()).toContainText('Moved out')
  await selectCard(page, 'Dime')
  const row = page.locator('.activity-row').filter({ hasText: 'KBank → Dime' }).first()
  await expect(row).toContainText('$100')
})

test('a buy with an additional cost saves the cost with the group and can be edited and deleted', async ({ page }) => {
  await selectCard(page, 'Dime')
  const form = await openAdd(page)
  await form.getByRole('tab', { name: 'Move', exact: true }).click()
  await expect(form.getByLabel('From account')).toHaveValue('dime')
  await form.getByLabel('To account').selectOption('dime')
  await form.getByLabel('To holding').selectOption('dime-nvda')
  await expect(form.getByLabel('To price per unit')).toHaveValue('236')
  await form.getByLabel('From amount').fill('118')
  await expect(form.getByLabel('To quantity')).toHaveValue('0.5')
  await form.getByRole('button', { name: '+ Add cost' }).click()
  await form.getByLabel('Cost amount').fill('0.15')
  await form.getByLabel('Cost label').fill('Commission')
  await save(form)
  await expect(form).toBeHidden()

  const row = page.locator('.activity-row').filter({ hasText: 'Buy NVDA 0.5' }).first()
  await expect(row).toContainText('฿5.13 costs')
  await row.click()
  const edit = page.getByRole('dialog', { name: 'Edit transaction' })
  await expect(edit.getByLabel('Cost label')).toHaveValue('Commission')
  await edit.getByLabel('Note').fill('Weekly buy')
  await save(edit)
  await expect(page.locator('.activity-row').filter({ hasText: 'Weekly buy' })).toHaveCount(1)

  await page.locator('.activity-row').filter({ hasText: 'Weekly buy' }).click()
  await page.getByRole('dialog', { name: 'Edit transaction' }).getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('alertdialog', { name: 'Delete this transaction?' }).getByRole('button', { name: 'Delete' }).click()
  await expect(page.locator('.activity-row').filter({ hasText: 'Weekly buy' })).toHaveCount(0)
})

test('adds an account from the carousel with an in-app form', async ({ page }) => {
  await page.locator('[data-add-card]').click()
  const form = page.getByRole('dialog', { name: 'New account' })
  await form.getByRole('button', { name: 'Add account' }).click()
  await expect(form.getByText('Enter a name')).toBeVisible()
  await form.getByLabel('Account name').fill('Krungsri')
  await form.getByRole('button', { name: 'Add account' }).click()
  await expect(form).toBeHidden()
  await expect(card(page, 'krungsri')).toHaveAttribute('aria-pressed', 'true')
  await expect(card(page, 'krungsri')).toContainText('฿0 this month')
})

test('adds a holding with Track profit from Accounts & holdings', async ({ page }) => {
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('button', { name: /Accounts & holdings/ }).click()
  await page.getByRole('region', { name: 'Dime' }).getByRole('button', { name: '+ Add holding' }).click()
  const form = page.getByRole('dialog', { name: 'New holding' })
  await expect(form.getByLabel('Track profit')).toBeChecked()
  await form.getByLabel('Symbol').fill('tsla')
  await form.getByLabel('Price currency').selectOption('USD')
  await form.getByRole('button', { name: 'Save holding' }).click()
  await expect(form).toBeHidden()
  await expect(page.getByRole('region', { name: 'Dime' })).toContainText('TSLA')
  await expect(page.getByLabel('Track profit for TSLA')).toBeChecked()
  await page.getByLabel('Track profit for TSLA').uncheck()
  await expect(page.getByLabel('Track profit for TSLA')).not.toBeChecked()
})

test('Profit follows the selected card', async ({ page }) => {
  await page.getByRole('tab', { name: 'Profit' }).click()
  await expect(page.locator('.holding-list')).toContainText('NVDA')
  await expect(page.locator('.holding-list')).toContainText('GOLD')
  await selectCard(page, 'Gold')
  await expect(page.locator('.holding-list')).not.toContainText('NVDA')
  await expect(page.locator('.holding-list')).toContainText('GOLD')
  await selectCard(page, 'KBank')
  await expect(page.getByText(/No tracked holdings here/)).toBeVisible()
})

test('price inputs explain how to update prices', async ({ page }) => {
  await page.getByRole('tab', { name: 'Profit' }).click()
  const nvdaPrice = page.getByLabel('NVDA price')
  const hint = page.getByText('Type a new price for any holding, then save.')
  const savePrices = page.getByRole('button', { name: 'Save prices' })

  await expect(nvdaPrice).toHaveAttribute('placeholder', 'New price')
  await expect(hint).toBeVisible()
  await expect(savePrices).toBeDisabled()

  await nvdaPrice.fill('250')
  await expect(hint).toBeHidden()
  await expect(savePrices).toBeEnabled()
})

test('a negative balance is kept and shown in red', async ({ page }) => {
  await selectCard(page, 'Cash')
  const form = await openAdd(page)
  await form.getByLabel('Remove from amount').fill('2000')
  await save(form)
  await expect(card(page, 'cash').locator('.card-value')).toHaveText('−฿1,090')
  await expect(card(page, 'cash').locator('.card-value')).toHaveClass(/negative/)
})

test('the Summary boundary counts transfers only when both accounts are included', async ({ page }) => {
  await page.getByRole('button', { name: 'Summary' }).click()
  await page.getByRole('button', { name: 'Previous month' }).click()

  await expect(page.getByRole('img', { name: 'expense total ฿560' })).toBeVisible()
  await expect(page.locator('.summary-lines')).toContainText('Moved out of counted accounts ฿6,005')

  await page.locator('.boundary-toggle').click()
  await page.getByRole('switch', { name: 'Count Dime' }).check()
  await page.getByRole('tab', { name: 'Transfers' }).click()

  await expect(page.getByRole('img', { name: 'transfer total ฿5,000' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'No tag, 3 entries, ฿5,000' })).toBeVisible()
  await expect(page.locator('.summary-total-copy')).toContainText('not counted')
  await page.getByRole('button', { name: 'No tag, 3 entries, ฿5,000' }).click()
  await expect(page.locator('.summary-drill')).toContainText('Dime top-up')
})

test('editing a Remove into a Move reduces spending and adds to Cash', async ({ page }) => {
  await page.getByRole('button', { name: 'Previous month' }).click()
  await selectCard(page, 'KBank')
  await page.locator('.activity-row').filter({ hasText: 'Grab' }).click()

  const form = page.getByRole('dialog', { name: 'Edit transaction' })
  await form.getByRole('tab', { name: 'Move', exact: true }).click()
  await form.getByLabel('To account').selectOption('cash')
  await save(form)
  await expect(form).toBeHidden()

  const grab = page.locator('.activity-row').filter({ hasText: 'Grab' })
  await expect(grab).toContainText('Not counted')

  await selectCard(page, 'All')
  await expect(page.locator('.ledger-totals')).toContainText('Spent฿375')
  await expect(card(page, 'cash').locator('.card-value')).toHaveText('฿1,095')
})

test('a failed add keeps the form and does not add a row', async ({ page }) => {
  await page.goto('/?visual=add-expense-create-error')
  await page.addStyleTag({ content: '.vc-switch, #__vconsole { display: none !important; }' })
  const form = page.getByRole('dialog', { name: 'Add transaction' })
  await expect(form).toBeVisible()
  const rowCount = await page.locator('.activity-row').count()
  await form.getByLabel('Remove from amount').fill('120')
  await save(form)

  await expect(page.getByRole('alert')).toContainText('Could not create transaction.')
  await expect(form).toBeVisible()
  await expect(form.getByLabel('Remove from amount')).toHaveValue('120')
  await form.locator('.sheet-close').click()
  await expect(page.locator('.activity-row')).toHaveCount(rowCount)
})

test('a failed delete keeps the transaction listed', async ({ page }) => {
  await page.goto('/?visual=edit-transaction-delete-error')
  await page.addStyleTag({ content: '.vc-switch, #__vconsole { display: none !important; }' })
  const form = page.getByRole('dialog', { name: 'Edit transaction' })
  await expect(form).toBeVisible()
  const note = await form.getByLabel('Note').inputValue()

  await form.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('alertdialog', { name: 'Delete this transaction?' }).getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('alert')).toContainText('Could not delete transaction.')
  await expect(form).toBeVisible()
  await form.locator('.sheet-close').click()
  await expect(page.locator('.activity-row').filter({ hasText: note })).toHaveCount(1)
})

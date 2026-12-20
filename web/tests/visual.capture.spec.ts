import { expect, test } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { visualQaScreens } from '../src/visual-qa/screens'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Keep the browser clock inside the sample data range (Oct–Dec 2026).
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-06T05:00:00.000Z'))
})

const obsoleteCaptures = new Set(['add-expense-picker', 'add-expense-picker-scrolled'])
const currentVisualQaScreens = visualQaScreens.filter((screen) => !obsoleteCaptures.has(screen.id))

for (const screen of currentVisualQaScreens) {
  test(`@capture captures ${screen.label} with deterministic mock data`, async ({ page }) => {
    await page.goto(screen.route)
    await expect(page.locator('[data-visual-ready="true"]')).toBeVisible()
    await expect(page.locator('.mobile-status-bar')).toHaveCount(0)
    const icons = page.locator('[data-category-icon-source]')
    if (await icons.count()) {
      await expect.poll(() => icons.evaluateAll((elements) => elements.every((element) => {
        if (!(element instanceof HTMLImageElement)) return true
        return element.complete && element.naturalWidth > 0
      }))).toBe(true)
    }
    await page.addStyleTag({ content: '.vc-switch, #__vconsole { display: none !important; } * { caret-color: transparent !important; }' })
    if (screen.id === 'home-transactions') {
      await page.locator('.activity').scrollIntoViewIfNeeded()
      await expect(page.locator('.activity-row').first()).toBeVisible()
    } else if (screen.id === 'summary-categories') {
      await page.getByRole('button', { name: 'Previous month' }).click()
      await expect(page.getByRole('button', { name: 'Select month, Nov 2026' })).toBeVisible()
      await page.locator('.breakdown > button').first().evaluate((element) => {
        window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 56)
      })
      await expect(page.locator('.breakdown > button').first()).toBeVisible()
    } else if (screen.id === 'receipt-results') {
      await expect(page.getByText('เพิ่มแล้ว', { exact: true })).toBeVisible()
      await expect(page.getByText('ซ้ำ ไม่ได้เพิ่ม', { exact: true })).toBeVisible()
      await expect(page.getByText('ไม่สำเร็จ', { exact: true })).toBeVisible()
    } else {
      await page.evaluate(() => window.scrollTo(0, 0))
    }
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 414)
    await page.screenshot({
      animations: 'disabled',
      path: path.join(projectRoot, 'public', 'visual-qa', 'actual', screen.actualFile),
    })
  })
}

test('visual QA gallery lists every capture and its route', async ({ page }) => {
  await page.goto('/visual-qa')
  await expect(page.getByRole('heading', { name: 'Reference and Playwright captures' })).toBeVisible()
  await expect(page.locator('.visual-qa-card')).toHaveCount(visualQaScreens.length)
  for (const screen of visualQaScreens) {
    await expect(page.getByRole('heading', { exact: true, name: screen.label })).toBeVisible()
    await expect(page.getByText(screen.route, { exact: true })).toBeVisible()
  }
  await page.screenshot({ fullPage: true, path: path.join(projectRoot, 'test-results', 'visual-qa-gallery.png') })
})

test('dark summary charts use the five cool and warm chart colors', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('paper-butter-theme', 'dark'))
  await page.goto('/?visual=summary')
  await expect(page.locator('[data-visual-ready="true"]')).toBeVisible()
  await expect.poll(() => page.locator(':root').evaluate(element => {
    const style = getComputedStyle(element)
    return [1, 2, 3, 4, 5].map(index => style.getPropertyValue(`--chart-color-${index}`).trim())
  })).toEqual(['#83b9ef', '#f08b7d', '#c5a6ef', '#8ad0a0', '#f2a65a'])
})

test('restores a trashed spreadsheet and returns to the Home carousel', async ({ page }) => {
  await page.goto('/?visual=sheet-trash')
  await expect(page.getByRole('heading', { name: 'Your spreadsheet is in the trash' })).toBeVisible()
  await page.getByRole('button', { name: 'Restore spreadsheet' }).click()
  await expect(page.locator('.account-carousel')).toBeVisible()
})

test('creates a replacement spreadsheet and returns to the Home carousel', async ({ page }) => {
  await page.goto('/?visual=sheet-trash')
  await page.getByRole('button', { name: 'Create new spreadsheet' }).click()
  await expect(page.locator('.account-carousel')).toBeVisible()
})

test('opens the root at the dashboard top', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.account-carousel')).toBeVisible()
  await expect(page.locator('.activity-row').first()).toBeVisible()
})

test('pulling down on the Google Sheet page refreshes the account status', async ({ page }) => {
  await page.goto('/?visual=profile')
  await page.getByRole('button', { name: 'Google Sheet' }).click()

  const refreshShell = page.locator('.pull-refresh-shell')
  await refreshShell.dispatchEvent('touchstart', { touches: [{ clientX: 207, clientY: 120, identifier: 1 }] })
  await refreshShell.dispatchEvent('touchmove', { touches: [{ clientX: 207, clientY: 220, identifier: 1 }] })
  await expect(page.getByText('Release to refresh')).toBeVisible()
  await refreshShell.dispatchEvent('touchend', { changedTouches: [{ clientX: 207, clientY: 220, identifier: 1 }], touches: [] })

  await expect(page.getByText('Refreshing your Sheet...')).toBeVisible()
  await expect(page.getByText('Refreshing your Sheet...')).toBeHidden()
  await expect(page.getByText('Connected', { exact: true })).toBeVisible()
})

test('imports a raw MeowJot CSV from the Profile menu in one flow', async ({ page }) => {
  await page.goto('/?visual=profile')
  await page.getByRole('button', { name: /Import from MeowJot/ }).click()
  await expect(page.getByRole('heading', { name: 'Import from MeowJot' })).toBeVisible()

  const importButton = page.getByRole('button', { name: 'Choose CSV and import' })
  await expect(importButton).toBeDisabled()
  await page.getByLabel('Save to account').selectOption('kbank')
  await page.getByLabel('Save to holding').selectOption('kbank-cash-thb')
  await importButton.click()

  await expect(page.getByText('meowjot-export.csv')).toBeVisible()
  await expect(page.getByText('462', { exact: true })).toBeVisible()
  await expect(page.getByText('9', { exact: true })).toBeVisible()
  await expect(page.getByText('5', { exact: true })).toBeVisible()
})

test('Home month navigation updates quickly and blocks future months', async ({ page }) => {
  await page.goto('/')
  const nextMonth = page.getByRole('button', { name: 'Next month' }).first()
  const previousMonth = page.getByRole('button', { name: 'Previous month' }).first()

  await expect(nextMonth).toBeDisabled()
  await previousMonth.click()
  await expect(page.getByRole('button', { name: 'Select month, Nov 2026' })).toBeVisible()
  await previousMonth.click()
  await previousMonth.click()

  await expect(page.getByRole('button', { name: 'Select month, Sep 2026' })).toBeVisible()
  await expect(nextMonth).toBeEnabled()
  expect(await nextMonth.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('button') === element
  })).toBe(true)
  await nextMonth.click()
  await nextMonth.click()
  await nextMonth.click()
  await expect(page.getByRole('button', { name: 'Select month, Dec 2026' })).toBeVisible()
  await expect(nextMonth).toBeDisabled()
})

test('opens the month picker from Home and loads the selected month', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Select month/ }).first().click()
  const picker = page.getByRole('dialog', { name: 'Select month' })
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: 'Aug' }).click()
  await picker.getByRole('button', { name: 'Select', exact: true }).click()
  await expect(picker).toBeHidden()
  await expect(page.getByRole('button', { name: 'Select month, Aug 2026' }).first()).toBeVisible()
})

test('Summary month navigation updates the month and blocks future months', async ({ page }) => {
  await page.goto('/?visual=summary')
  const previousMonth = page.getByRole('button', { name: 'Previous month' })
  const nextMonth = page.getByRole('button', { name: 'Next month' })

  await previousMonth.click()
  await expect(page.getByRole('button', { name: 'Select month, Nov 2026' })).toBeVisible()
  await expect(nextMonth).toBeEnabled()
  await nextMonth.click()
  await expect(page.getByRole('button', { name: 'Select month, Dec 2026' })).toBeVisible()
  await expect(nextMonth).toBeDisabled()
})

test('keeps the snapped account card and activity list within the phone width', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.account-card.selected')).toBeVisible()
  expect(await page.locator('.activity').evaluate(element => element.getBoundingClientRect().right)).toBeLessThanOrEqual(414)
})

test('shows grouped ledger transfers as not counted', async ({ page }) => {
  await page.goto('/?visual=home-dashboard')
  await expect(page.locator('.activity')).toBeVisible()
  await expect(page.locator('.ledger-totals')).toContainText('Spent')
})

test('keeps month labels fully visible and Home month arrows usable', async ({ page }) => {
  await page.goto('/')
  const previousMonth = page.getByRole('button', { name: 'Previous month' }).first()
  const nextMonth = page.getByRole('button', { name: 'Next month' }).first()
  const monthText = page.locator('.month-nav .month-label-button strong')
  await previousMonth.click()
  await expect(monthText).toHaveText('Nov 2026')
  expect(await monthText.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)

  await previousMonth.click()
  await expect(monthText).toHaveText('Oct 2026')
  expect(await monthText.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  await expect(previousMonth).toBeVisible()
  await expect(nextMonth).toBeVisible()
  await nextMonth.click()
  await expect(monthText).toHaveText('Nov 2026')
})

test('keeps the floating Home navigation fixed and the last entry clear of its actions', async ({ page }) => {
  await page.goto('/')
  const navigation = page.getByRole('navigation', { name: 'Main' })
  const initialBottom = await navigation.evaluate((element) => Math.round(element.getBoundingClientRect().bottom))
  expect(initialBottom).toBe(await page.evaluate(() => window.innerHeight - 24))
  await expect(navigation.getByRole('button')).toHaveCount(5)
  await expect(navigation.getByRole('button', { name: 'Add entry' })).toBeVisible()
  await expect(navigation.getByRole('button', { name: 'Scan receipt' })).toBeVisible()
  await expect(page.locator('.entry-fabs')).toHaveCount(0)

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  expect(await navigation.evaluate((element) => Math.round(element.getBoundingClientRect().bottom))).toBe(initialBottom)
  const contentClearance = await page.locator('.activity-row').last().evaluate((element) => {
    const navigation = document.querySelector('.bottom-nav')!.getBoundingClientRect()
    return navigation.top - element.getBoundingClientRect().bottom
  })
  expect(contentClearance).toBeGreaterThanOrEqual(0)
})

test('accepts Thai text in categories, tags, and transaction notes', async ({ page }) => {
  await page.goto('/?visual=categories-expense')
  await expect.poll(() => page.evaluate(() => document.fonts.check('16px "Ngern Pai Nai Thai"', 'ภาษาไทย'))).toBe(true)
  await page.getByRole('button', { name: 'Add category' }).click()
  const categoryEditor = page.locator('.manager-editor')
  await categoryEditor.getByPlaceholder('Category name').fill('อาหารและเครื่องดื่ม')
  await categoryEditor.getByRole('button', { name: 'Add category' }).click()
  await expect(page.getByText('อาหารและเครื่องดื่ม')).toBeVisible()

  await page.goto('/?visual=tags')
  await page.getByRole('button', { name: 'Add tag' }).click()
  const tagEditor = page.locator('.tag-editor')
  await tagEditor.getByPlaceholder('Tag name, up to 20 characters').fill('รายเดือนพิเศษ')
  await tagEditor.getByRole('button', { name: 'Save tag' }).click()
  await expect(page.getByText('รายเดือนพิเศษ')).toBeVisible()

  await page.goto('/?visual=add-expense')
  const form = page.getByRole('dialog', { name: 'Add transaction' })
  await form.getByLabel('Remove from quantity').fill('120')
  await form.getByLabel('Note').fill('ข้าวกลางวันกับแม่')
  await form.getByRole('button', { name: 'Food', exact: true }).click()
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.activity-row').filter({ hasText: 'ข้าวกลางวันกับแม่' })).toBeVisible()
})

test('shows configured images on expense and income category screens', async ({ page }) => {
  await page.route('https://raw.githubusercontent.com/**', async (route) => {
    await route.fulfill({
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAQH/6f1xGQAAAABJRU5ErkJggg==', 'base64'),
      contentType: 'image/png',
    })
  })

  for (const [route, count] of [['/?visual=categories-expense', 15], ['/?visual=categories-income', 6]] as const) {
    await page.goto(route)
    await expect(page.locator('[data-visual-ready="true"]')).toBeVisible()
    const images = page.locator('[data-category-icon-source="image"]')
    await expect(images).toHaveCount(count)
    await expect(images.first()).toHaveAttribute('src', /^https:\/\/raw\.githubusercontent\.com\//)
    await expect.poll(() => images.evaluateAll((elements) => elements.every((element) => (element as HTMLImageElement).naturalWidth > 0))).toBe(true)
    const iconBounds = await images.first().evaluate((image) => {
      const imageBounds = image.getBoundingClientRect()
      const container = image.parentElement
      if (!container) throw new Error('Category icon container is missing.')
      const containerBounds = container.getBoundingClientRect()
      return {
        containerHeight: containerBounds.height,
        containerWidth: containerBounds.width,
        imageHeight: imageBounds.height,
        imageWidth: imageBounds.width,
        overflow: getComputedStyle(container).overflow,
      }
    })
    expect(iconBounds.overflow).toBe('hidden')
    expect(iconBounds.imageHeight).toBeLessThan(iconBounds.containerHeight)
    expect(iconBounds.imageWidth).toBeLessThan(iconBounds.containerWidth)
  }
})

test('uses the built-in category icon when configured images fail', async ({ page }) => {
  await page.route('https://raw.githubusercontent.com/**', (route) => route.abort())
  await page.goto('/?visual=categories-expense')
  await expect(page.locator('[data-visual-ready="true"]')).toBeVisible()

  await expect(page.locator('[data-category-icon-source="fallback"]')).toHaveCount(15)
  await expect(page.locator('.category-list img')).toHaveCount(0)
})

test('uses each category breakdown color in the pie chart', async ({ page }) => {
  await page.goto('/?visual=summary')
  await expect(page.locator('[data-visual-ready="true"]')).toBeVisible()
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(page.getByRole('button', { name: 'Select month, Nov 2026' })).toBeVisible()

  const rows = page.locator('.breakdown > button')
  // Two expense categories plus moved-out spending now included in Uncategorized.
  await expect(rows).toHaveCount(3)
  await expect(rows.filter({ hasText: 'Uncategorized' })).toHaveCount(1)

  // Resolve each custom property to rgb() so it compares with the computed gradient.
  const barColors = await rows.evaluateAll((elements) => elements.map((row) => {
    const probe = document.createElement('i'); probe.style.color = getComputedStyle(row).getPropertyValue('--breakdown-color').trim()
    document.body.append(probe); const value = getComputedStyle(probe).color; probe.remove(); return value
  }))
  const pieChart = await page.locator('.donut').evaluate((element) => getComputedStyle(element).backgroundImage)
  expect(new Set(barColors).size).toBe(barColors.length)
  for (const barColor of barColors) expect(pieChart).toContain(barColor)
})

test('follows the system theme and saves explicit changes across pages and reloads', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/?visual=home-dashboard')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'Profile', exact: true }).click()
  await page.getByRole('button', { name: 'Switch light or dark theme' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByRole('button', { name: 'Profile', exact: true }).click()
  await page.getByRole('button', { name: 'Switch light or dark theme' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('opens a Summary category to list its entries and returns to Summary', async ({ page }) => {
  await page.goto('/?visual=summary')
  await expect(page.locator('[data-visual-ready="true"]')).toBeVisible()
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(page.getByRole('button', { name: 'Select month, Nov 2026' })).toBeVisible()

  const firstRow = page.locator('.breakdown > button').first()
  const name = (await firstRow.locator('.row-copy > strong').textContent())?.trim() ?? ''
  expect(name).toBe('Uncategorized')
  await firstRow.click()
  await expect(page.locator('.drill-head h2')).toHaveText(name)
  const entries = page.locator('.summary-drill .activity-row')
  expect(await entries.count()).toBeGreaterThan(0)
  await expect(entries.filter({ hasText: 'Dime top-up' })).toHaveCount(1)
  await expect(entries.filter({ hasText: 'Gold bar' })).toHaveCount(1)

  await page.getByRole('button', { name: 'Back to Summary' }).click()
  await expect(page.locator('.breakdown > button')).not.toHaveCount(0)
})

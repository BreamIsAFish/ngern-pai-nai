import { expect, test } from '@playwright/test'

test('Minecraft background adds no page height and shrinks with the content', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-06T05:00:00.000Z'))
  await page.setViewportSize({ width: 402, height: 874 })
  const pageHeight = () => page.evaluate(() => document.scrollingElement!.scrollHeight)

  // An empty Home is exactly as tall in the Minecraft skin as in the default skin.
  await page.goto('/')
  await expect(page.locator('.account-carousel')).toBeVisible()
  const plainHeight = await pageHeight()
  await page.evaluate(() => localStorage.setItem('ngern-skin', 'minecraft'))
  await page.goto('/')
  await expect(page.locator('.block-world')).toBeAttached()
  await page.waitForTimeout(300)
  expect(Math.abs(await pageHeight() - plainHeight)).toBeLessThanOrEqual(1)

  // Taller content grows the background; when the content gets short again, so does the page.
  await page.evaluate(() => {
    const filler = document.createElement('div')
    filler.id = 'filler'
    filler.style.height = '2000px'
    document.querySelector('.home-page')!.append(filler)
  })
  await expect.poll(async () => Number((await page.locator('.block-world').evaluate((el) => (el as HTMLElement).style.height)).replace('px', ''))).toBeGreaterThan(plainHeight + 1500)
  await page.evaluate(() => document.getElementById('filler')!.remove())
  await expect.poll(pageHeight).toBeLessThanOrEqual(plainHeight + 1)
})

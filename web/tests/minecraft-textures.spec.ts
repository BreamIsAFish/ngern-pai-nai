import { expect, test } from '@playwright/test'
import { zipSync, strToU8 } from 'fflate'
import type { Page } from '@playwright/test'

// A tiny 16x16 PNG of one colour, made in the page, standing in for a game texture (no game files in tests).
async function png(page: Page, colour: string): Promise<Uint8Array> {
  const bytes = await page.evaluate(async (fill) => {
    const canvas = document.createElement('canvas')
    canvas.width = 16
    canvas.height = 16
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, 16, 16)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'))
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  }, colour)
  return new Uint8Array(bytes)
}

test('Minecraft textures can be loaded from a pack, survive a reload, and be removed', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 })
  await page.addInitScript(() => localStorage.setItem('ngern-skin', 'minecraft'))
  // Whether the background shows the imported magenta stone (darkened by the day or night overlay).
  const stonePixel = () => page.locator('.block-world canvas').evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    for (let i = 0; i < data.length; i += 4) if (data[i] > 60 && data[i + 2] > 60 && data[i + 1] * 4 < data[i]) return 'magenta'
    return 'none'
  })

  await page.goto('/?visual=profile')
  const block = 'assets/minecraft/textures/block/'
  const pack = zipSync({
    'version.json': strToU8(JSON.stringify({ id: 'test-1', name: 'test-1' })),
    [`${block}stone.png`]: await png(page, '#ff00ff'),
    [`${block}dirt.png`]: await png(page, '#ff00ff'),
  })
  const row = page.getByRole('button', { name: /Minecraft textures/ })
  await expect(row).toContainText('Built-in drawings')
  await expect(page.getByRole('button', { name: /Remove imported textures/ })).toHaveCount(0)

  await page.getByLabel('Minecraft .jar or resource pack .zip').setInputFiles({ name: 'pack.zip', mimeType: 'application/zip', buffer: Buffer.from(pack) })
  await expect(row).toContainText('Minecraft test-1 · 2 textures')
  await expect.poll(stonePixel).toBe('magenta')

  await page.reload()
  await expect(page.getByRole('button', { name: /Minecraft textures/ })).toContainText('Minecraft test-1')
  await expect.poll(stonePixel).toBe('magenta')

  await page.getByRole('button', { name: /Remove imported textures/ }).click()
  await expect(page.getByRole('button', { name: /Minecraft textures/ })).toContainText('Built-in drawings')
  await expect.poll(stonePixel).not.toBe('magenta')

  // A file without block textures shows a message and changes nothing.
  await page.getByLabel('Minecraft .jar or resource pack .zip').setInputFiles({ name: 'notes.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({ 'a.txt': strToU8('x') })) })
  await expect(page.getByRole('button', { name: /Minecraft textures/ })).toContainText('No Minecraft block textures found')
})

test('the texture row only shows in the Minecraft skin', async ({ page }) => {
  await page.goto('/?visual=profile')
  await expect(page.getByRole('button', { name: /Theme/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Minecraft textures/ })).toHaveCount(0)
})

import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { TEXTURES } from './block-textures/textures.js'

const output = fileURLToPath(new URL('../src/theme/skins/minecraft/blockTextures.ts', import.meta.url))
const alphabet = [...Array(94)].map((_, i) => String.fromCharCode(i + 33)).filter((char) => char !== '.')
const transparent = (colour) => !colour || colour === 'transparent' || /^rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/i.test(colour)
const table = TEXTURES.map(([name, generate]) => {
  const pixels = generate()
  if (pixels.length !== 256) throw new Error(name + ' returned ' + pixels.length + ' pixels; expected 256')
  const palette = [...new Set(pixels.filter((colour) => !transparent(colour)))]
  if (palette.length > alphabet.length) throw new Error('Palette too large for ' + name + ': ' + palette.length)
  const indices = pixels.map((colour) => {
    if (transparent(colour)) return '.'
    return alphabet[palette.indexOf(colour)]
  }).join('')
  return [name, palette, indices]
})

const lines = [
  '// Generated file. Regenerate with node web/scripts/bake-block-textures.mjs.',
  "import type { Px } from './textures'",
  '',
  'export type BlockName =',
  ...table.map(([name], index) => '  ' + (index === 0 ? '' : '| ') + JSON.stringify(name)),
  '',
  'const DATA: Record<BlockName, { palette: string[]; indices: string }> = {',
  ...table.map(([name, palette, indices]) => '  ' + JSON.stringify(name) + ': { palette: ' + JSON.stringify(palette) + ', indices: ' + JSON.stringify(indices) + ' },'),
  '}',
  '',
  'export function block(name: BlockName): Px {',
  '  const { palette, indices } = DATA[name]',
  "  return Array.from(indices, (index) => index === '.' ? 'rgba(0,0,0,0)' : palette[index.charCodeAt(0) - 33 - (index.charCodeAt(0) > 46 ? 1 : 0)])",
  '}',
  '',
]
await writeFile(output, lines.join('\n'))

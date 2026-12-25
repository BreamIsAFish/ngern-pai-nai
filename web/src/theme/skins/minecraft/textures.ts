// Minecraft skin textures: baked procedural blocks with imported pack textures taking priority.
import { block } from './blockTextures'
import { importedTexture } from './texturePack'

export type Px = string[] // 256 colours, row by row
const N = 16

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Blotchy value noise: random per pixel, then blended with neighbours (wraps, so tiles join). */
function blotch(seed: number, smooth = 1): number[] {
  const r = rng(seed)
  let v = Array.from({ length: N * N }, () => r())
  for (let k = 0; k < smooth; k++) {
    v = v.map((_, i) => {
      const x = i % N, y = (i / N) | 0
      let sum = 0
      for (const [dx, dy, w] of [[0, 0, 4], [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1]]) sum += v[((y + dy + N) % N) * N + ((x + dx + N) % N)] * w
      return sum / 8
    })
  }
  const min = Math.min(...v), max = Math.max(...v)
  return v.map((n) => (n - min) / (max - min || 1))
}

function fromNoise(seed: number, palette: string[], smooth = 1, jitter = 0.25): Px {
  const n = blotch(seed, smooth), r = rng(seed * 7 + 3)
  return n.map((v) => {
    const t = Math.min(0.999, Math.max(0, v + (r() - 0.5) * jitter))
    return palette[Math.floor(t * palette.length)]
  })
}

export const stone = (_seed = 11): Px => block('stone')
export const dirt = (_seed = 21): Px => block('dirt')
export const grassTop = (_seed = 31): Px => block('grass_block_top')
export const grassSide = (_seed = 41): Px => block('grass_block_side')
export const deepslate = (_seed = 51): Px => block('deepslate')
export const bedrock = (_seed = 61): Px => block('bedrock')

export const ores = {
  coal: (): Px => block('coal_ore'),
  copper: (): Px => block('copper_ore'),
  iron: (): Px => block('iron_ore'),
  gold: (): Px => block('gold_ore'),
  redstone: (): Px => block('redstone_ore'),
  emerald: (): Px => block('emerald_ore'),
  lapis: (): Px => block('lapis_ore'),
  diamond: (): Px => block('diamond_ore'),
  deepDiamond: (): Px => block('deepslate_diamond_ore'),
}

/** Item frame: dark wood rim with lighter edge pixels and darker corners, leather backing. */
export function itemFrame(): Px {
  const r = rng(91)
  const back = fromNoise(92, ['#9c6b3f', '#a8774a', '#b38253', '#bd8c5c'], 1, 0.2)
  return back.map((c, i) => {
    const x = i % N, y = (i / N) | 0
    const edge = Math.min(x, y, N - 1 - x, N - 1 - y)
    const corner = (x < 2 || x > 13) && (y < 2 || y > 13)
    if (corner) return x === y || x + y === 15 ? '#3a2412' : '#4f3119'
    if (edge === 0) return '#3a2412'
    if (edge === 1) return (x + y) % 3 === 0 ? '#8a5a2e' : r() < 0.5 ? '#6e4423' : '#5f3a1d'
    if (edge === 2) return y === 2 || x === 2 ? '#4a2d16' : '#c99a68' // inner bevel: shadow top/left, light bottom/right
    return c
  })
}

function transparent(c: string) {
  if (c === '' || c.toLowerCase() === 'transparent') return true
  const rgba = c.match(/^rgba\(\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*([^)]+)\)$/i)
  return Boolean(rgba && Number(rgba[1]) === 0)
}

export function toDataUrl(px: Px, scale = 1): string {
  const canvas = document.createElement('canvas')
  canvas.width = N * scale
  canvas.height = N * scale
  const ctx = canvas.getContext('2d')!
  px.forEach((c, i) => {
    if (transparent(c)) return
    ctx.fillStyle = c
    ctx.fillRect((i % N) * scale, ((i / N) | 0) * scale, scale, scale)
  })
  return canvas.toDataURL('image/png')
}

export function toCanvas(px: Px): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = N
  canvas.height = N
  const ctx = canvas.getContext('2d')!
  px.forEach((c, i) => {
    if (transparent(c)) return
    ctx.fillStyle = c
    ctx.fillRect(i % N, (i / N) | 0, 1, 1)
  })
  return canvas
}

/** Publish the textures the CSS uses (item frame, button stone, dirt) as CSS variables. */
export function installSkinTextures() {
  const root = document.documentElement.style
  root.setProperty('--mc-item-frame', `url(${importedTexture('itemFrame')?.toDataURL('image/png') ?? toDataUrl(itemFrame())})`)
  root.setProperty('--mc-stone', `url(${importedTexture('stone')?.toDataURL('image/png') ?? toDataUrl(stone(5))})`)
  root.setProperty('--mc-fluff', `url(${toDataUrl(fromNoise(99, ['#e9e9e9', '#f2f2f2', '#f8f8f8', '#ffffff', '#ffffff'], 0, 0.2))})`)
  root.setProperty('--mc-dirt', `url(${importedTexture('dirt')?.toDataURL('image/png') ?? toDataUrl(dirt(6))})`)
}

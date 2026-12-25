// Minecraft skin: original 16x16 block textures drawn in code (no game files).
// Each texture is a 16x16 array of colours; helpers below build them with seeded noise
// so they read like Java Edition blocks (per-pixel shading, blotches, ore clusters).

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

const STONE = ['#5f5f5f', '#6b6b6b', '#747474', '#7d7d7d', '#7d7d7d', '#878787', '#8f8f8f', '#9a9a9a']
const DIRT = ['#5a3c27', '#6a4a32', '#79553a', '#79553a', '#866043', '#966c4a', '#a57751']
const GRASS = ['#4a8a2f', '#549c35', '#5da83b', '#66b443', '#72be4c', '#7fc757']
const DEEP = ['#2e2e35', '#383840', '#404049', '#484851', '#505059', '#5a5a63']
const BEDROCK = ['#0d0d0d', '#262626', '#3b3b3b', '#565656', '#7a7a7a', '#a0a0a0']

export const stone = (seed = 11) => fromNoise(seed, STONE, 1, 0.35)
export const dirt = (seed = 21) => fromNoise(seed, DIRT, 0, 0.1)
export const grassTop = (seed = 31) => fromNoise(seed, GRASS, 0, 0.1)

export function grassSide(seed = 41): Px {
  const d = dirt(seed), g = grassTop(seed + 1), r = rng(seed)
  const depth = Array.from({ length: N }, () => 2 + Math.floor(r() * 3) + (r() < 0.25 ? 2 : 0))
  return d.map((c, i) => {
    const x = i % N, y = (i / N) | 0
    if (y < depth[x]) return g[i]
    if (y === depth[x] && r() < 0.5) return '#3f7a27'
    return c
  })
}

export function deepslate(seed = 51): Px {
  // Horizontal grain: noise stretched along rows.
  const r = rng(seed)
  const rows = Array.from({ length: N }, () => r())
  const n = blotch(seed, 0)
  return n.map((v, i) => {
    const y = (i / N) | 0
    const t = Math.min(0.999, Math.max(0, rows[y] * 0.55 + v * 0.45 + (((i % N) + y * 3) % 7 === 0 ? -0.2 : 0)))
    return DEEP[Math.floor(t * DEEP.length)]
  })
}

export function bedrock(seed = 61): Px {
  // Chaotic 2x2-ish clumps of black and grey.
  const r = rng(seed)
  const coarse = Array.from({ length: 64 }, () => Math.floor(r() * BEDROCK.length))
  return Array.from({ length: N * N }, (_, i) => {
    const x = i % N, y = (i / N) | 0
    let idx = coarse[((y >> 1) * 8) + (x >> 1)]
    if (r() < 0.3) idx = Math.floor(r() * BEDROCK.length)
    return BEDROCK[idx]
  })
}

/** Hand-placed ore clusters (same layout for every ore, like Java ores share a stone base). */
const ORE_SHAPE = [
  '................',
  '..ab............',
  '.abbc.....ab....',
  '..bcc....abbc...',
  '...c......bcc...',
  '...........c....',
  '.....ab.........',
  '....abbc.....ab.',
  '....bbcc....abbc',
  '.....cc.....bcc.',
  '..............c.',
  '.ab.............',
  'abbc.....ab.....',
  '.bcc....abbc....',
  '..c.....bbcc....',
  '.........cc.....',
]

function ore(base: Px, light: string, mid: string, dark: string, shape = ORE_SHAPE): Px {
  return base.map((c, i) => {
    const ch = shape[(i / N) | 0][i % N]
    return ch === 'a' ? light : ch === 'b' ? mid : ch === 'c' ? dark : c
  })
}

const DIAMOND_SHAPE = [
  '................',
  '...a............',
  '..abc......a....',
  '...c......abc...',
  '...........c....',
  '......a.........',
  '.....abc........',
  '....abbbc.......',
  '.....bbc.....a..',
  '......c.....abc.',
  '.............c..',
  '..a.............',
  '.abc.....a......',
  '..c.....abc.....',
  '.........c......',
  '................',
]

export const ores = {
  coal: () => ore(stone(71), '#3a3a3a', '#222222', '#111111'),
  iron: () => ore(stone(72), '#e8c9ad', '#d8a98a', '#a8775a'),
  gold: () => ore(stone(73), '#fff5a0', '#f5d43a', '#c18a14'),
  redstone: () => ore(stone(74), '#ff5a4a', '#d81010', '#8a0000'),
  lapis: () => ore(stone(75), '#5d8cf0', '#1f4fc7', '#123084'),
  diamond: () => ore(stone(76), '#d4fffa', '#4ee8db', '#18a39a', DIAMOND_SHAPE),
  deepDiamond: () => ore(deepslate(77), '#d4fffa', '#4ee8db', '#18a39a', DIAMOND_SHAPE),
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

export function toDataUrl(px: Px, scale = 1): string {
  const canvas = document.createElement('canvas')
  canvas.width = N * scale
  canvas.height = N * scale
  const ctx = canvas.getContext('2d')!
  px.forEach((c, i) => {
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

// Original 16x16 block textures, drawn in code (no game files). Each generator returns
// 256 colours (row by row); null means transparent. Written to port straight to TypeScript.
const N = 16
const at = (x, y) => ((y + N) % N) * N + ((x + N) % N)

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = (r, list) => list[Math.floor(r() * list.length)]
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

/** Index grid: base level plus short horizontal runs of lighter and darker tones (stone, deepslate). */
function streaks(r, levels, base, runs, minLen, maxLen, jitter) {
  const g = Array.from({ length: N * N }, () => clamp(base + (r() < jitter ? (r() < 0.5 ? -1 : 1) : 0), 0, levels - 1))
  for (let k = 0; k < runs; k++) {
    const x0 = Math.floor(r() * N), y = Math.floor(r() * N), len = minLen + Math.floor(r() * (maxLen - minLen + 1))
    const light = r() < 0.5
    const level = light ? clamp(base + 1 + Math.floor(r() * 2), 0, levels - 1) : clamp(base - 1 - Math.floor(r() * 2), 0, levels - 1)
    for (let i = 0; i < len; i++) g[at(x0 + i, y)] = level
  }
  return g
}

const STONE = ['#626262', '#6c6c6c', '#747474', '#7d7d7d', '#858585', '#8f8f8f', '#999999']
export function stone(seed = 11) {
  const r = rng(seed)
  return streaks(r, STONE.length, 3, 30, 2, 4, 0.35).map((i) => STONE[i])
}

const DEEP = ['#2f2f33', '#38383c', '#414145', '#49494e', '#535358', '#5d5d62', '#68686d']
export function deepslate(seed = 51) {
  const r = rng(seed)
  return streaks(r, DEEP.length, 3, 34, 3, 6, 0.3).map((i) => DEEP[i])
}

const DIRT = ['#5b3f2a', '#6a4a31', '#79563a', '#866043', '#936a4a', '#a07552']
export function dirt(seed = 21) {
  const r = rng(seed)
  const px = Array.from({ length: N * N }, () => DIRT[clamp(3 + Math.round((r() + r() - 1) * 2.4), 0, DIRT.length - 1)])
  // dark clumps and a few grey pebbles
  for (let k = 0; k < 7; k++) { const x = Math.floor(r() * N), y = Math.floor(r() * N); px[at(x, y)] = DIRT[0]; if (r() < 0.6) px[at(x + 1, y)] = DIRT[1] }
  for (let k = 0; k < 4; k++) px[at(Math.floor(r() * N), Math.floor(r() * N))] = pick(r, ['#7f7f7f', '#6e6e6e', '#8c8c8c'])
  return px
}

/** Grey value noise times a biome tint, the way the game colours grass and leaves. */
const tint = ([tr, tg, tb], v) => `rgb(${Math.round(tr * v)},${Math.round(tg * v)},${Math.round(tb * v)})`
const PLAINS_GRASS = [126, 200, 92]
const OAK_LEAVES = [96, 168, 52]
export function grassTop(seed = 31) {
  const r = rng(seed)
  return Array.from({ length: N * N }, () => tint(PLAINS_GRASS, 0.62 + Math.floor(r() * 6) * 0.065))
}

export function grassSide(seed = 41) {
  const r = rng(seed), base = dirt(seed + 5), green = grassTop(seed + 1)
  const depth = Array.from({ length: N }, () => 3 + (r() < 0.45 ? 1 : 0))
  // a few narrow drips hanging lower
  for (let k = 0; k < 4; k++) depth[Math.floor(r() * N)] += 1 + Math.floor(r() * 3)
  return base.map((c, i) => {
    const x = i % N, y = (i / N) | 0
    if (y < depth[x]) return green[i]
    if (y === depth[x]) return r() < 0.5 ? '#5c4129' : c
    return c
  })
}

const COBBLE_LIGHT = ['#a9a9a9', '#b3b3b3', '#9f9f9f']
const COBBLE_MID = ['#8c8c8c', '#939393', '#878787']
const COBBLE_SHADE = ['#767676', '#6f6f6f']
const MORTAR = ['#4f4f4f', '#575757', '#5f5f5f']
export function cobblestone(seed = 67) {
  const r = rng(seed), seeds = []
  for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 3; gx++) seeds.push([gx * 5.33 + (gy % 2) * 2.6 + r() * 3, gy * 4 + r() * 2.5])
  const d = (x, y, [sx, sy]) => { const dx = Math.min(Math.abs(x - sx), N - Math.abs(x - sx)), dy = Math.min(Math.abs(y - sy), N - Math.abs(y - sy)); return Math.hypot(dx, dy) }
  const signed = (v, s) => { let dv = v - s; if (dv > N / 2) dv -= N; if (dv < -N / 2) dv += N; return dv }
  return Array.from({ length: N * N }, (_, i) => {
    const x = i % N + 0.5, y = ((i / N) | 0) + 0.5
    const ds = seeds.map((s) => d(x, y, s)), order = ds.map((v, k) => [v, k]).sort((a, b) => a[0] - b[0])
    if (order[1][0] - order[0][0] < 1.0) return pick(r, MORTAR)
    const [sx, sy] = seeds[order[0][1]], dx = signed(x, sx), dy = signed(y, sy)
    if (dx + dy < -1.5) return pick(r, COBBLE_LIGHT) // lit from the top-left
    if (dx + dy > 2.5) return pick(r, COBBLE_SHADE)
    return pick(r, COBBLE_MID)
  })
}

const BEDROCK = ['#0d0d0d', '#262626', '#3a3a3a', '#535353', '#6e6e6e', '#8a8a8a', '#a9a9a9']
export function bedrock(seed = 61) {
  const r = rng(seed), px = new Array(N * N)
  for (let y = 0; y < N; y++) {
    let x = 0
    while (x < N) {
      const len = 1 + Math.floor(r() * 3)
      const roll = r(), level = roll < 0.38 ? Math.floor(r() * 2) : roll < 0.72 ? 2 + Math.floor(r() * 2) : 4 + Math.floor(r() * 3)
      for (let i = 0; i < len && x < N; i++, x++) px[at(x, y)] = BEDROCK[level]
    }
  }
  return px
}

const ORE_STONE = ['#5c5c5c', '#686868', '#727272', '#7c7c7c', '#868686', '#919191', '#9e9e9e']
/** Ore background: like stone but blockier and with more contrast. */
function oreStone(seed) {
  const r = rng(seed)
  return streaks(r, ORE_STONE.length, 3, 46, 1, 3, 0.5).map((i) => ORE_STONE[i])
}

/**
 * Ore clusters: wide, rounded lumps, bright in the middle and top, dark on the lower and left edge,
 * sitting in a pocket of darker or ore-tinted stone. colours = [highlight, light, mid, dark, tint].
 */
function oreOn(base, seed, colours, { count, w: [w0, w1], h: [h0, h1], mix }) {
  const r = rng(seed * 13 + 1), px = base.slice(), used = new Set()
  let placed = 0, tries = 0
  while (placed < count && tries++ < 400) {
    const w = w0 + Math.floor(r() * (w1 - w0 + 1)), h = h0 + Math.floor(r() * (h1 - h0 + 1))
    const x0 = Math.floor(r() * N), y0 = Math.floor(r() * N)
    const cells = []
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const nx = (x + 0.5) / w * 2 - 1, ny = (y + 0.5) / h * 2 - 1
      const inside = nx * nx + ny * ny * 0.8 <= 1.05 || (h <= 2 && Math.abs(nx) < 0.9)
      if (inside && !(Math.abs(nx) > 0.6 && Math.abs(ny) > 0.5 && r() < 0.6)) cells.push([x, y])
    }
    // keep a one-pixel gap from other clusters
    if (cells.some(([x, y]) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => used.has(at(x0 + x + dx, y0 + y + dy))))) continue
    const inCluster = new Set(cells.map(([x, y]) => at(x0 + x, y0 + y)))
    // pocket: darker or tinted stone right around the lump
    for (const [x, y] of cells) for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1], [-1, 1], [1, 1]]) {
      const k = at(x0 + x + dx, y0 + y + dy)
      if (inCluster.has(k) || used.has(k)) continue
      const roll = r()
      if (dy >= 0 && roll < 0.45) px[k] = colours[4]
      else if (roll < 0.7) px[k] = ORE_STONE[1]
    }
    const [hi, light, mid, dark] = colours
    for (const [x, y] of cells) {
      const k = at(x0 + x, y0 + y)
      const up = !inCluster.has(at(x0 + x, y0 + y - 1)), down = !inCluster.has(at(x0 + x, y0 + y + 1))
      const left = !inCluster.has(at(x0 + x - 1, y0 + y)), right = !inCluster.has(at(x0 + x + 1, y0 + y))
      let c = mid
      if (down || (left && !up)) c = dark
      else if (up && !down) c = right ? mid : light
      else c = light
      if (!down && !left && r() < 0.35) c = hi
      if (mix && r() < 0.45) c = [mix[0], mix[0], mix[1], mix[1]][[hi, light, mid, dark].indexOf(c)] ?? c
      px[k] = c
    }
    cells.forEach(([x, y]) => used.add(at(x0 + x, y0 + y)))
    placed++
  }
  return px
}
export const ORE_COLOURS = {
  coal: ['#51514a', '#3d3d37', '#2c2c28', '#161614', '#5a5a56'],
  copper: ['#f39a6a', '#e07a4d', '#b8582f', '#7d3a1d', '#857f72'],
  iron: ['#efd2b8', '#d9b08f', '#b58e70', '#836248', '#8a8070'],
  gold: ['#fffc9a', '#fce94a', '#e8a92c', '#a5701b', '#968a5c'],
  redstone: ['#ff8f86', '#f7271c', '#c3170e', '#7c0d08', '#b39696'],
  emerald: ['#c9ffd6', '#53e36d', '#1aa63b', '#0b6820', '#7d9a83'],
  lapis: ['#8eaaff', '#5272e2', '#2847c6', '#15277c', '#66708e'],
  diamond: ['#ecfffb', '#93f1e3', '#4ecbbf', '#2a8c83', '#8eaead'],
}
const ORE_SHAPES = {
  coal: { count: 5, w: [3, 5], h: [2, 3] },
  copper: { count: 6, w: [3, 5], h: [2, 2], mix: ['#69c7a6', '#3a8d72'] },
  iron: { count: 5, w: [3, 5], h: [2, 2] },
  gold: { count: 5, w: [2, 4], h: [2, 3] },
  redstone: { count: 5, w: [4, 6], h: [2, 2] },
  emerald: { count: 5, w: [3, 3], h: [3, 3] },
  lapis: { count: 8, w: [2, 4], h: [1, 2] },
  diamond: { count: 7, w: [2, 4], h: [1, 2] },
}
const ore = (kind, seed, base = oreStone) => oreOn(base(seed), seed, ORE_COLOURS[kind], ORE_SHAPES[kind])
export const coalOre = (s = 71) => ore('coal', s)
export const copperOre = (s = 78) => ore('copper', s)
export const ironOre = (s = 72) => ore('iron', s)
export const goldOre = (s = 73) => ore('gold', s)
export const redstoneOre = (s = 74) => ore('redstone', s)
export const emeraldOre = (s = 79) => ore('emerald', s)
export const lapisOre = (s = 75) => ore('lapis', s)
export const diamondOre = (s = 76) => ore('diamond', s)
export const deepslateDiamondOre = (s = 77) => ore('diamond', s, deepslate)

const BARK = ['#3f2f1b', '#4f3b22', '#5e4729', '#6b5231', '#785c37', '#86673e']
export function oakLog(seed = 81) {
  const r = rng(seed), px = new Array(N * N)
  for (let x = 0; x < N; x++) {
    const colBase = 2 + Math.floor(r() * 3)
    let y = 0
    while (y < N) {
      const len = 2 + Math.floor(r() * 6), level = clamp(colBase + Math.floor(r() * 3) - 1, 0, BARK.length - 1)
      for (let i = 0; i < len && y < N; i++, y++) px[at(x, y)] = BARK[level]
    }
  }
  // dark cracks between the bark ridges
  for (let k = 0; k < 6; k++) { const x = Math.floor(r() * N), y0 = Math.floor(r() * N), len = 3 + Math.floor(r() * 5); for (let i = 0; i < len; i++) px[at(x, y0 + i)] = BARK[0] }
  return px
}

const PLANK = ['#9c7d4c', '#a78550', '#b08e59', '#b99761', '#c09f68']
export function oakPlanks(seed = 83) {
  const r = rng(seed), px = new Array(N * N)
  for (let y = 0; y < N; y++) {
    const row = y % 4
    let x = 0
    while (x < N) {
      const len = 2 + Math.floor(r() * 5), level = row === 0 ? 3 + Math.floor(r() * 2) : 1 + Math.floor(r() * 3)
      for (let i = 0; i < len && x < N; i++, x++) px[at(x, y)] = PLANK[level]
    }
    if (row === 3) for (let xx = 0; xx < N; xx++) px[at(xx, y)] = r() < 0.85 ? '#735a35' : '#806440'
  }
  // board ends: a dark notch in each board, staggered
  for (let b = 0; b < 4; b++) { const x = (b % 2 ? 3 : 11) + Math.floor(r() * 2); px[at(x, b * 4 + 1)] = '#7d6139'; px[at(x, b * 4 + 2)] = '#7d6139' }
  return px
}

export function oakLeaves(seed = 82) {
  const r = rng(seed), px = Array.from({ length: N * N }, () => tint(OAK_LEAVES, 0.55 + Math.floor(r() * 6) * 0.08))
  // holes in small clumps
  for (let k = 0; k < 22; k++) {
    const x = Math.floor(r() * N), y = Math.floor(r() * N)
    px[at(x, y)] = null
    if (r() < 0.5) px[at(x + (r() < 0.5 ? 1 : 0), y + 1)] = null
  }
  return px
}

export function torch() {
  const px = new Array(N * N).fill(null)
  for (let y = 6; y < 16; y++) { px[at(7, y)] = y < 10 ? '#8a6a3a' : '#6e5228'; px[at(8, y)] = y < 10 ? '#735730' : '#5a4220' }
  px[at(7, 5)] = '#ffd84a'; px[at(8, 5)] = '#f5a623'
  px[at(7, 4)] = '#ffffa8'; px[at(8, 4)] = '#ffd84a'
  px[at(7, 3)] = '#ffe066'; px[at(8, 3)] = '#ffb52e'
  return px
}

export const TEXTURES = [
  ['grass_block_top', grassTop, 'Grass_Block'],
  ['grass_block_side', grassSide, 'Grass_Block'],
  ['dirt', dirt, 'Dirt'],
  ['stone', stone, 'Stone'],
  ['cobblestone', cobblestone, 'Cobblestone'],
  ['coal_ore', coalOre, 'Coal_Ore'],
  ['copper_ore', copperOre, 'Copper_Ore'],
  ['iron_ore', ironOre, 'Iron_Ore'],
  ['gold_ore', goldOre, 'Gold_Ore'],
  ['redstone_ore', redstoneOre, 'Redstone_Ore'],
  ['emerald_ore', emeraldOre, 'Emerald_Ore'],
  ['lapis_ore', lapisOre, 'Lapis_Lazuli_Ore'],
  ['diamond_ore', diamondOre, 'Diamond_Ore'],
  ['deepslate', deepslate, 'Deepslate'],
  ['deepslate_diamond_ore', deepslateDiamondOre, 'Diamond_Ore'],
  ['bedrock', bedrock, 'Bedrock'],
  ['oak_log', oakLog, 'Log'],
  ['oak_leaves', oakLeaves, 'Leaves'],
  ['oak_planks', oakPlanks, 'Planks'],
  ['torch', torch, 'Torch'],
]

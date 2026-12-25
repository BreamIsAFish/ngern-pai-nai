import { useEffect, useRef } from 'react'
import { bedrock, deepslate, dirt, grassSide, ores, stone, toCanvas, type Px } from './textures'
import { CHANGE_EVENT, importedTexture, type PackKey } from './texturePack'

// Minecraft skin background: a 2D cross-section of 64px blocks behind the page.
// Sky and grass at the top, then dirt, stone with ores, deepslate, and bedrock at the
// very bottom of the scrollable page. Drawn once per size or theme change.

const BLOCK = 64 // CSS px per block (16 texels x 4)
const T = 16

function rand(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0
    s ^= s >>> 12
    return (s >>> 0) / 4294967296
  }
}

function leaves(): Px {
  const r = rand(301)
  return Array.from({ length: 256 }, () => {
    const v = r()
    return v < 0.12 ? 'rgba(0,0,0,0)' : v < 0.4 ? '#2f6b1f' : v < 0.75 ? '#3c8228' : '#4c9a33'
  })
}
function oakLog(): Px {
  const r = rand(302)
  return Array.from({ length: 256 }, (_, i) => {
    const x = i % 16
    const stripe = x % 4 === 0 ? '#4a3520' : x % 4 === 2 ? '#6b4f2e' : '#5c4227'
    return r() < 0.15 ? '#3d2b19' : stripe
  })
}
function torch(): Px {
  return Array.from({ length: 256 }, (_, i) => {
    const x = i % 16, y = (i / 16) | 0
    if (x >= 7 && x <= 8 && y >= 6 && y <= 15) return y < 8 ? (x === 7 ? '#ffd84a' : '#ffaa1e') : (x === 7 ? '#8a6338' : '#6b4a28')
    if (x >= 7 && x <= 8 && y === 5) return '#fff3a8'
    return 'rgba(0,0,0,0)'
  })
}

export default function BlockWorld() {
  const host = useRef<HTMLDivElement>(null)
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current!, box = host.current!, page = box.parentElement!
    const own = (key: PackKey, drawn: () => Px) => importedTexture(key) ?? toCanvas(drawn())
    const build = () => ({
      grass: own('grass', grassSide), dirt: own('dirt', dirt), stone: own('stone', stone), deep: own('deep', deepslate), bedrock: own('bedrock', bedrock),
      coal: own('coal', ores.coal), iron: own('iron', ores.iron), gold: own('gold', ores.gold), redstone: own('redstone', ores.redstone),
      lapis: own('lapis', ores.lapis), diamond: own('diamond', ores.diamond), deepDiamond: own('deepDiamond', ores.deepDiamond),
      leaves: own('leaves', leaves), log: own('log', oakLog), torch: own('torch', torch),
    })
    let tex = build()
    let lastKey = ''
    const draw = () => {
      const night = document.documentElement.dataset.theme === 'dark'
      box.style.height = '0px'
      const width = page.clientWidth, height = Math.max(page.scrollHeight, window.innerHeight)
      box.style.height = `${height}px`
      const key = `${width}x${height}:${night}`
      if (key === lastKey) return
      lastKey = key
      const cols = Math.ceil(width / BLOCK), rows = Math.ceil(height / BLOCK)
      canvas.width = cols * T
      canvas.height = rows * T
      canvas.style.width = `${cols * BLOCK}px` // whole blocks; the box (overflow hidden) crops the extra
      canvas.style.height = `${rows * BLOCK}px`
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingEnabled = false
      const r = rand(7)

      // Layer plan in block rows: sky, grass, dirt, stone (stretches), deepslate, bedrock.
      const skyRows = 2, dirtRows = 2, bedRows = 1
      const deepRows = rows >= 14 ? 3 : 2
      const stoneRows = Math.max(1, rows - skyRows - 1 - dirtRows - deepRows - bedRows)
      const dirtTop = skyRows + 1, stoneTop = dirtTop + dirtRows, deepTop = stoneTop + stoneRows, bedTop = rows - bedRows

      // Sky
      const sky = ctx.createLinearGradient(0, 0, 0, (skyRows + 1) * T)
      if (night) { sky.addColorStop(0, '#05071a'); sky.addColorStop(1, '#141c46') } else { sky.addColorStop(0, '#6f9cf2'); sky.addColorStop(1, '#a9c6ff') }
      ctx.fillStyle = sky
      ctx.fillRect(0, 0, canvas.width, (skyRows + 1) * T)
      if (night) {
        for (let i = 0; i < 40; i++) { ctx.fillStyle = r() < 0.7 ? '#ffffff' : '#9fb4ff'; ctx.fillRect(Math.floor(r() * canvas.width), Math.floor(r() * skyRows * T), 1, 1) }
        ctx.fillStyle = '#e9ecd8'; ctx.fillRect(canvas.width - 22, 6, 8, 8)
        ctx.fillStyle = '#c9ccb6'; ctx.fillRect(canvas.width - 20, 8, 2, 2); ctx.fillRect(canvas.width - 17, 11, 2, 1)
      } else {
        ctx.fillStyle = 'rgba(255,255,255,.92)'
        ctx.fillRect(4, 6, 22, 4); ctx.fillRect(10, 3, 10, 3)
        ctx.fillRect(canvas.width - 40, 13, 26, 4); ctx.fillRect(canvas.width - 32, 10, 12, 3)
      }

      // Ground blocks
      const layerOf = (row: number, col: number) => {
        const wob = (seed: number) => (rand(seed * 977 + col * 31)() < 0.35 ? 1 : 0)
        if (row === skyRows) return 'grass'
        if (row >= bedTop || (row === bedTop - 1 && wob(3))) return 'bedrock'
        if (row >= deepTop - wob(2)) return 'deep'
        if (row >= stoneTop - (stoneTop - 1 > skyRows ? wob(1) : 0)) return 'stone'
        return 'dirt'
      }
      for (let row = skyRows; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const kind = layerOf(row, col)
          let img = tex[kind]
          const roll = r()
          if (kind === 'stone') {
            const depth = stoneRows > 1 ? (row - stoneTop) / (stoneRows - 1) : 0.5
            const pick: [number, keyof typeof tex][] = depth < 0.34 ? [[0.1, 'coal'], [0.16, 'iron']]
              : depth < 0.7 ? [[0.05, 'iron'], [0.09, 'gold'], [0.13, 'redstone'], [0.17, 'lapis'], [0.19, 'coal']]
                : [[0.06, 'diamond'], [0.1, 'redstone'], [0.13, 'gold'], [0.16, 'lapis']]
            const hit = pick.find(([p]) => roll < p)
            if (hit) img = tex[hit[1]]
          } else if (kind === 'deep' && roll < 0.08) img = tex.deepDiamond
          ctx.drawImage(img, col * T, row * T)
        }
      }
      // A small oak tree standing on the grass at the left edge.
      ctx.drawImage(tex.log, 0, (skyRows - 1) * T)
      ctx.drawImage(tex.leaves, 0, (skyRows - 2) * T)
      ctx.drawImage(tex.leaves, T, (skyRows - 2) * T)

      // Lighting: lighter overlay by day, the menu-style dark overlay at night. The sky stays clear.
      const groundY = (skyRows + 1) * T
      ctx.fillStyle = night ? 'rgba(0,0,0,.62)' : 'rgba(0,0,0,.25)'
      ctx.fillRect(0, groundY, canvas.width, canvas.height - groundY)
      if (night) {
        ctx.fillStyle = 'rgba(0,0,0,.35)'
        ctx.fillRect(0, skyRows * T, canvas.width, T)
        // Torches on the stone with warm block light around them.
        const spots = [stoneTop, Math.floor((stoneTop + deepTop) / 2), deepTop].filter((v, i, a) => v < bedTop && a.indexOf(v) === i)
        spots.forEach((row, i) => {
          const col = i % 2 === 0 ? 0 : cols - 1
          const cx = col * T + T / 2, cy = row * T + T / 2
          ctx.globalCompositeOperation = 'lighter'
          const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, T * 1.8)
          glow.addColorStop(0, 'rgba(255,170,60,.45)')
          glow.addColorStop(1, 'rgba(255,140,40,0)')
          ctx.fillStyle = glow
          ctx.fillRect(cx - T * 2, cy - T * 2, T * 4, T * 4)
          ctx.globalCompositeOperation = 'source-over'
          ctx.drawImage(tex.torch, col * T, row * T)
        })
      }
    }
    let timer = 0
    const schedule = () => { window.clearTimeout(timer); timer = window.setTimeout(draw, 60) }
    draw()
    const sizes = new ResizeObserver(schedule)
    sizes.observe(page)
    Array.from(page.children).forEach((child) => sizes.observe(child))
    const children = new MutationObserver(() => { Array.from(page.children).forEach((child) => sizes.observe(child)); schedule() })
    children.observe(page, { childList: true })
    const theme = new MutationObserver(schedule)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    window.addEventListener('resize', schedule)
    const repack = () => { tex = build(); lastKey = ''; schedule() }
    window.addEventListener(CHANGE_EVENT, repack)
    return () => { window.clearTimeout(timer); sizes.disconnect(); children.disconnect(); theme.disconnect(); window.removeEventListener('resize', schedule); window.removeEventListener(CHANGE_EVENT, repack) }
  }, [])

  return <div aria-hidden="true" className="block-world" ref={host}><canvas ref={ref} /></div>
}

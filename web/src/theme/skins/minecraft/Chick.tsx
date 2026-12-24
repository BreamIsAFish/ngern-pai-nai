import type { CSSProperties, ReactNode } from 'react'

// Minecraft skin mascot: an original blocky baby chick, in a flat 2D sprite and a CSS 3D model.

// ---- 2D sprite (side view, facing right), one character per pixel ----
const SPRITE_SLEEP = [
  '................',
  '......LLLL......',
  '....LLYYYYLL....',
  '...LYYYYYYYYL...',
  '..LYYYYYYYEEYO..',
  '..YYYYYYYYYYYOo.',
  '..YYWWWYYYYYYY..',
  '.YYWWWWWYYYYYYY.',
  '.YYYWWWWYYYYYYY.',
  '.DYYYYYYYYYYYYD.',
  '.DDYYYYYYYYYYDD.',
  '..DDDYYYYYYDDD..',
  '.....o....o.....',
  '....oo...oo.....',
]
const SPRITE_AWAKE = SPRITE_SLEEP.map((row, y) => (y === 4 ? '..LYYYYYYYYKYO..' : row))
const COLORS: Record<string, string> = {
  L: '#fff4b8', Y: '#f7df6a', D: '#d3b244', W: '#e6c552', O: '#f39a2b', o: '#d0731a', E: '#4a3414', K: '#1d1a14',
}

export function Chick2D({ sleeping = true }: { sleeping?: boolean }) {
  const rows = sleeping ? SPRITE_SLEEP : SPRITE_AWAKE
  const rects: ReactNode[] = []
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch !== '.') rects.push(<rect key={`${x}-${y}`} x={x} y={y} width="1.02" height="1.02" fill={COLORS[ch]} />)
  }))
  return <svg className="mc-chick-2d" viewBox="0 0 16 14" shapeRendering="crispEdges" aria-hidden="true">
    <ellipse cx="7" cy="13.7" rx="5" ry=".5" fill="rgba(0,0,0,.25)" />
    <g className="mc-chick-breathe">{rects}</g>
  </svg>
}

// ---- 3D model: cuboids with six faces each ----
interface BoxProps { w: number; h: number; d: number; x: number; y: number; z: number; tone: 'body' | 'head' | 'beak' | 'leg' | 'wing'; className?: string; side?: ReactNode }

function Box({ w, h, d, x, y, z, tone, className, side }: BoxProps) {
  const face = (name: string, width: number, height: number, transform: string, extra?: ReactNode) =>
    <i className={`mc-face mc-${name}`} style={{ width, height, left: (w - width) / 2, top: (h - height) / 2, transform }}>{extra}</i>
  const style: CSSProperties = { width: w, height: h, left: x - w / 2, top: y - h / 2, transform: `translateZ(${z}px)` }
  return <span className={`mc-box mc-${tone} ${className ?? ''}`} style={style}>
    {face('front', w, h, `translateZ(${d / 2}px)`, side)}
    {face('back', w, h, `rotateY(180deg) translateZ(${d / 2}px)`, side)}
    {face('right', d, h, `rotateY(90deg) translateZ(${w / 2}px)`)}
    {face('left', d, h, `rotateY(-90deg) translateZ(${w / 2}px)`)}
    {face('top', w, d, `rotateX(90deg) translateZ(${h / 2}px)`)}
    {face('bottom', w, d, `rotateX(-90deg) translateZ(${h / 2}px)`)}
  </span>
}

/** u = size of one model pixel in CSS px. The model faces right, turned 3/4 toward the viewer. */
export function Chick3D({ sleeping = true, u = 5 }: { sleeping?: boolean; u?: number }) {
  const eye = <b className={sleeping ? 'mc-eye closed' : 'mc-eye'} style={{ width: u, height: sleeping ? Math.max(2, u * 0.4) : u, right: u * 0.8, top: u * 1.6 }} />
  return <span className={`mc-chick-3d ${sleeping ? 'sleeping' : ''}`} aria-hidden="true">
    <span className="mc-chick-rig">
      <span className="mc-chick-breathe3d">
        <Box tone="body" w={6 * u} h={5 * u} d={6 * u} x={0} y={0} z={0} />
        <Box tone="wing" className="mc-wing-a" w={3.4 * u} h={3 * u} d={u * 0.8} x={-0.6 * u} y={0.2 * u} z={3.3 * u} />
        <Box tone="wing" className="mc-wing-b" w={3.4 * u} h={3 * u} d={u * 0.8} x={-0.6 * u} y={0.2 * u} z={-3.3 * u} />
        <span className="mc-chick-head">
          <Box tone="head" w={5 * u} h={5 * u} d={5 * u} x={1.8 * u} y={-4.2 * u} z={0} side={eye} />
          <Box tone="beak" w={1.6 * u} h={1.1 * u} d={2 * u} x={5.1 * u} y={-3.4 * u} z={0} />
        </span>
      </span>
      <Box tone="leg" w={0.8 * u} h={1.6 * u} d={0.8 * u} x={0.9 * u} y={3.2 * u} z={1.5 * u} />
      <Box tone="leg" w={0.8 * u} h={1.6 * u} d={0.8 * u} x={0.9 * u} y={3.2 * u} z={-1.5 * u} />
    </span>
  </span>
}

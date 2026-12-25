import { useEffect, useRef } from 'react'

// Minecraft skin: the baby chick that lives on top of the selected account card.
// It walks left and right along the card's top edge, pauses to look around or peck,
// sometimes sits down to sleep, and turns around at the card's edges.
// Movement is CSS transforms set from one requestAnimationFrame loop; React renders once.

const BODY = [
  '......LLLL......',
  '....LLYYYYLL....',
  '...LYYYYYYYYL...',
  '..LYYYYYYYY.YO..',
  '..YYYYYYYYYYYOo.',
  '..YYWWWYYYYYYY..',
  '.YYWWWWWYYYYYYY.',
  '.YYYWWWWYYYYYYY.',
  '.DYYYYYYYYYYYYD.',
  '.DDYYYYYYYYYYDD.',
  '..DDDYYYYYYDDD..',
]
const LEGS_A = ['.....o....o.....', '....oo...oo.....']
const LEGS_B = ['......o..o......', '.....oo..oo.....']
const COLORS: Record<string, string> = {
  L: '#fff4b8', Y: '#f7df6a', D: '#d3b244', W: '#e6c552', O: '#f39a2b', o: '#d0731a',
}
const EYE_X = 11, EYE_Y = 3

function pixels(rows: string[], top: number) {
  return rows.flatMap((row, y) => [...row].map((ch, x) => ch === '.' ? null
    : <rect key={`${x}-${y}`} x={x} y={y + top} width="1.02" height="1.02" fill={COLORS[ch]} />))
}

/** One sprite with every part; the wrapper's classes pick legs, eye and pose. 16 x 13 pixels. */
function Sprite() {
  return <svg className="mc-walker-sprite" viewBox="0 0 16 13" shapeRendering="crispEdges" aria-hidden="true">
    <g className="mc-walker-body">
      {pixels(BODY, 0)}
      <rect className="mc-walker-eye-open" x={EYE_X} y={EYE_Y} width="1.02" height="1.02" fill="#1d1a14" />
      <rect className="mc-walker-eye-shut" x={EYE_X - 0.2} y={EYE_Y + 0.55} width="1.4" height=".45" fill="#4a3414" />
    </g>
    <g className="mc-walker-legs-a">{pixels(LEGS_A, 11)}</g>
    <g className="mc-walker-legs-b">{pixels(LEGS_B, 11)}</g>
  </svg>
}

type Mode = 'walk' | 'look' | 'peck' | 'sleep'
const SPEED = 22 // px per second
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo)

export default function CardWalker() {
  const lane = useRef<HTMLSpanElement>(null)
  const chick = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const laneEl = lane.current!, el = chick.current!
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let x = 0, dir = 1, mode: Mode = 'sleep', modeLeft = between(2, 4), walkLeft = 0
    let last = 0, frame = 0, visible = true, blinkLeft = between(2, 5)

    const width = () => Math.max(0, laneEl.clientWidth - el.offsetWidth)
    const setMode = (next: Mode) => {
      mode = next
      el.dataset.mode = next
      if (next === 'walk') walkLeft = between(30, Math.max(60, width() * 0.7))
      else modeLeft = next === 'sleep' ? between(6, 12) : next === 'peck' ? between(1.2, 2.4) : between(1, 3)
    }
    const nextAfterStop = () => {
      const roll = Math.random()
      setMode(roll < 0.15 ? 'sleep' : roll < 0.4 ? 'peck' : roll < 0.6 ? 'look' : 'walk')
      if (mode === 'look' && Math.random() < 0.5) dir = -dir
    }
    const flip = el.querySelector<HTMLElement>('.mc-walker-flip')!
    const place = () => { el.style.transform = `translateX(${x.toFixed(1)}px)`; flip.style.transform = `scaleX(${dir})` }

    x = width() * between(0.15, 0.85)
    setMode(reduced ? 'sleep' : 'look')
    place()
    if (reduced) return

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0
      last = now
      if (!visible || document.hidden) return
      blinkLeft -= dt
      if (blinkLeft <= 0) {
        el.classList.add('blink')
        window.setTimeout(() => el.classList.remove('blink'), 140)
        blinkLeft = between(2, 5)
      }
      if (mode === 'walk') {
        const max = width(), step = SPEED * dt
        x += step * dir
        walkLeft -= step
        if (x <= 0 || x >= max) { x = Math.max(0, Math.min(max, x)); dir = -dir }
        if (walkLeft <= 0) nextAfterStop()
      } else {
        modeLeft -= dt
        if (modeLeft <= 0) setMode('walk')
      }
      place()
    }
    frame = requestAnimationFrame(tick)
    const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; last = 0 })
    seen.observe(laneEl)
    return () => { cancelAnimationFrame(frame); seen.disconnect() }
  }, [])

  return <span aria-hidden="true" className="mc-card-walker" ref={lane}>
    <span className="mc-walker" data-mode="sleep" ref={chick}>
      <i className="hamster-z hamster-z-one">z</i>
      <i className="hamster-z hamster-z-two">z</i>
      <i className="hamster-z hamster-z-three">Z</i>
      <span className="mc-walker-flip"><Sprite /></span>
    </span>
  </span>
}

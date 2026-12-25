import type { ComponentType } from 'react'

// Minecraft skin: original pixel-art icons in the Java item style (chunky dark outline,
// flat colours with a little shading). One character per pixel; '.' is transparent.

const PALETTE: Record<string, string> = {
  K: '#1e1e1e', // outline
  W: '#ffffff', w: '#c6c6c6', // white and its shade
  R: '#b3412f', r: '#8a2f21', // roof
  P: '#c29d62', p: '#9c7a45', // planks
  D: '#6b4a2a', d: '#e8c14a', // door and knob
  B: '#8fd3ff', // window / glass
  G: '#62c454', g: '#3e8f35', Y: '#f0c43a', y: '#b98b1d', E: '#e0533d', e: '#a3341f', // chart bars
  S: '#f4ecd6', s: '#d6c9a6', L: '#8a8577', // paper and its lines
  H: '#5a3a22', F: '#d9a982', f: '#b98664', N: '#a0704f', M: '#7a3f2c', I: '#3b2a1e', // head
  O: '#7b5532', // handle
}

const ICONS: Record<string, string[]> = {
  home: [
    '.......KK.......',
    '......KRRK......',
    '.....KRRRrK.....',
    '....KRRRRRrK....',
    '...KRRRRRRRrK...',
    '..KRRRRRRRRRrK..',
    '.KKKKKKKKKKKKKK.',
    '..KPPPPPPPPPPK..',
    '..KPKKKPPKKKPK..',
    '..KPKBBKPKDDKp..',
    '..KPKBBKPKDDKp..',
    '..KPKKKPPKdDKp..',
    '..KPPPPPPKDDKp..',
    '..KppppppKDDKp..',
    '..KKKKKKKKKKKK..',
  ],
  chart: [
    '...........KKKK.',
    '...........KGgK.',
    '...........KGgK.',
    '......KKKK.KGgK.',
    '......KYyK.KGgK.',
    '......KYyK.KGgK.',
    '......KYyK.KGgK.',
    '.KKKK.KYyK.KGgK.',
    '.KEeK.KYyK.KGgK.',
    '.KEeK.KYyK.KGgK.',
    '.KEeK.KYyK.KGgK.',
    '.KEeK.KYyK.KGgK.',
    'KKKKKKKKKKKKKKKK',
  ],
  plus: [
    '.....KKKKK......',
    '.....KWWwK......',
    '.....KWWwK......',
    '.....KWWwK......',
    'KKKKKKWWwKKKKKK.',
    'KWWWWWWWWWWWWwK.',
    'KWWWWWWWWWWWWwK.',
    'KwwwwwWWwwwwwwK.',
    'KKKKKKWWwKKKKKK.',
    '.....KWWwK......',
    '.....KWWwK......',
    '.....KwwwK......',
    '.....KKKKK......',
  ],
  receipt: [
    '...KKKKKKKKKK...',
    '...KSSSSSSSSsK..',
    '...KSLLLLLSSsK..',
    '...KSSSSSSSSsK..',
    '...KSLLLLSSSsK..',
    '...KSSSSSSSSsK..',
    '...KSLLLLLLSsK..',
    '...KSSSSSSSSsK..',
    '...KSLLLSSSSsK..',
    '...KSSSSSSSSsK..',
    '...KSSSSSSSSsK..',
    '...KSsKSsKSsKK..',
    '...KK.KK.KK.K...',
  ],
  profile: [
    '...KKKKKKKKKK...',
    '...KHHHHHHHHK...',
    '...KHHHHHHHHK...',
    '...KHFFFFFFHK...',
    '...KFFFFFFFFK...',
    '...KFWIFFWIFK...',
    '...KFFFFFFFFK...',
    '...KFFFNNFFFK...',
    '...KFFMMMMFFK...',
    '...KfFFFFFFfK...',
    '...KffffffffK...',
    '...KKKKKKKKKK...',
  ],
  back: [
    '........KK......',
    '.......KWwK.....',
    '......KWwK......',
    '.....KWwK.......',
    '....KWwK........',
    '....KWwK........',
    '.....KWwK.......',
    '......KWwK......',
    '.......KWwK.....',
    '........KK......',
  ],
  'chevron-right': [
    '......KK........',
    '.....KWwK.......',
    '......KWwK......',
    '.......KWwK.....',
    '........KWwK....',
    '........KWwK....',
    '.......KWwK.....',
    '......KWwK......',
    '.....KWwK.......',
    '......KK........',
  ],
  search: [
    '...KKKKK........',
    '..KBBBBBK.......',
    '.KBWWBBBBK......',
    '.KBWBBBBBK......',
    '.KBBBBBBBK......',
    '.KBBBBBBBK......',
    '.KBBBBBBBK......',
    '..KBBBBBKK......',
    '...KKKKKOOK.....',
    '.........KOOK...',
    '..........KOOK..',
    '...........KOOK.',
    '............KK..',
  ],
  close: [
    '.KK........KK...',
    'KWwK......KWwK..',
    '.KWwK....KWwK...',
    '..KWwK..KWwK....',
    '...KWwKKWwK.....',
    '....KWWWwK......',
    '....KWWWwK......',
    '...KWwKKWwK.....',
    '..KWwK..KWwK....',
    '.KWwK....KWwK...',
    'KWwK......KWwK..',
    '.KK........KK...',
  ],
}

function PixelIcon({ rows, size }: { rows: string[]; size: number }) {
  const top = Math.floor((16 - rows.length) / 2)
  return <svg aria-hidden="true" className="icon mc-pixel-icon" height={size} shapeRendering="crispEdges" viewBox="0 0 16 16" width={size}>
    {rows.flatMap((row, y) => [...row].map((ch, x) => ch === '.' ? null
      : <rect fill={PALETTE[ch]} height="1.02" key={`${x}-${y}`} width="1.02" x={x} y={y + top} />))}
  </svg>
}

export const pixelIcons: Record<string, ComponentType<{ size: number }>> = Object.fromEntries(
  Object.entries(ICONS).map(([name, rows]) => [name, ({ size }: { size: number }) => <PixelIcon rows={rows} size={size} />]),
)

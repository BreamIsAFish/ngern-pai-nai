// Original 16x16 procedural block textures. Transparent pixels use an empty string.
const N = 16
const at = (x, y) => ((y + N) % N) * N + ((x + N) % N)
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const pick = (r, a) => a[Math.floor(r() * a.length)]
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const fillCounts = (seed, entries) => { const r = rng(seed), a = entries.flatMap(([c, n]) => Array(n).fill(c)); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }
// Smooth seeded field mapped to a palette, giving broad pixel clusters without image sampling.
function patches(seed, palette, weights) {
  const r = rng(seed), noise = Array.from({ length: 256 }, () => r()), vals = noise.map((v, i) => (v * 4 + noise[at(i % 16 + 1, (i / 16) | 0)] + noise[at(i % 16 - 1, (i / 16) | 0)] + noise[at(i % 16, ((i / 16) | 0) + 1)] + noise[at(i % 16, ((i / 16) | 0) - 1)]) / 8)
  const order = vals.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), out = Array(256); let k = 0
  for (let p = 0; p < palette.length; p++) for (let n = 0; n < weights[p]; n++) out[order[k++][1]] = palette[p]
  return out
}
const STONE = ['#7f7f7f','#747474','#8f8f8f','#686868']
const DIRT = ['#79553a','#966c4a','#b9855c','#593d29']
export function stone(seed=11) { const r=rng(seed), px=patches(seed,STONE,[118,71,50,17]); for(let y=0;y<16;y++) for(let x=0;x<16;x++){const q=r(); if(q<.42) px[at(x,y)]=pick(r,[STONE[0],STONE[1],STONE[2],STONE[3]]); if(q<.12) px[at(x,y)]=pick(r,[STONE[0],STONE[1],STONE[2]])} return px }
export function dirt(seed=21) { const r=rng(seed), px=patches(seed,DIRT,[107,68,39,42]); for(const i of [19,83,174,223,49,150,205]) px[i]=i%2?'#878787':'#6c6c6c'; return px }
const tint = ([r,g,b], f) => `rgb(${Math.round(r*f)},${Math.round(g*f)},${Math.round(b*f)})`
const PLAINS_GRASS=[145,189,89], OAK_LEAVES=[119,171,47]
export function grassTop(seed=31) { const r=rng(seed), field=patches(seed,['#777777','#818181','#888888','#8f8f8f','#979797','#a0a0a0'],[22,42,62,58,46,26]); return field.map(c=>{const v=parseInt(c.slice(1,3),16); return `rgb(${Math.round(v*145/255)},${Math.round(v*189/255)},${Math.round(v*89/255)})`}) }
export function grassSide(seed=41) { const r=rng(seed), px=dirt(seed+5), grass=grassTop(seed+1), depth=Array.from({length:16},(_,x)=>3+(x%5===0?1:0)); for(let x=0;x<16;x++) if(r()<.5) depth[x]=2+Math.floor(r()*3); return px.map((c,i)=>{const x=i%16,y=i>>4; return y<depth[x]?grass[i]:y===depth[x]&&r()<.48?pick(r,DIRT):c}) }
const COB=['#888788','#616161','#6e6d6d','#a6a6a6','#b5b5b5','#525252']
export function cobblestone(seed=67) { const r=rng(seed), centers=[]; for(let gy=-1;gy<6;gy++) for(let gx=-1;gx<6;gx++) centers.push([gx*4+(gy%2)*2+r()*.8,gy*3+r()*.5]); return Array.from({length:256},(_,i)=>{const x=i%16+.5,y=(i>>4)+.5;let best=99,second=99,bi=0; centers.forEach(([a,b],j)=>{const d=Math.hypot((x-a)*.9,(y-b)*1.1);if(d<best){second=best;best=d;bi=j}else if(d<second)second=d});if(second-best<.78)return pick(r,['#525252','#616161','#525252']);const dx=x-centers[bi][0],dy=y-centers[bi][1];if(dx+dy<-.25)return pick(r,['#b5b5b5','#a6a6a6']);return pick(r,['#888788','#888788','#6e6d6d','#a6a6a6'])}) }
const DEEP=['#515151','#3d3d43','#646464','#2f2f37','#797979']
export function deepslate(seed=51) { const r=rng(seed),px=Array(256).fill(DEEP[1]);for(let y=0;y<16;){const h=2+Math.floor(r()*2);let x=0;while(x<16){const len=2+Math.floor(r()*5),c=pick(r,[DEEP[0],DEEP[1],DEEP[2],DEEP[3],DEEP[4]]);for(let yy=y;yy<Math.min(16,y+h);yy++)for(let xx=x;xx<Math.min(16,x+len);xx++)px[at(xx,yy)]=c;x+=len}if(r()<.7){const xx=Math.floor(r()*15),yy=Math.min(15,y+Math.floor(r()*h));px[at(xx,yy)]=DEEP[4]}y+=h}return px }
const BED=['#333333','#575757','#979797','#636363','#222222']
export function bedrock(seed=61) { const r=rng(seed),px=patches(seed,BED,[88,59,49,42,18]);for(let n=0;n<18;n++){const x=Math.floor(r()*15),y=Math.floor(r()*16),c=pick(r,BED);px[at(x,y)]=c;px[at(x+1,y)]=c}return px }
const OREBASE=['#7f7f7f','#747474','#8f8f8f','#686868']
const BASE_COUNTS=[118,71,50,17]
function oreTexture(kind,seed,deep=false) {
 const r=rng(seed), base=deep?patches(seed+300,DEEP,[78,70,58,26,24]):patches(seed+300,OREBASE,BASE_COUNTS), out=base.slice()
 if(kind==='coal') {
  const clumps=[[3,3,5,4],[10,2,3,3],[1,9,4,3],[7,8,3,3],[12,11,3,3],[5,13,2,2]]
  for(const [cx,cy,w,h] of clumps) for(let y=0;y<h;y++) for(let x=0;x<w;x++){const dx=(x+.5-w/2)/(w/2),dy=(y+.5-h/2)/(h/2);if(dx*dx+dy*dy<1.12){let c;if(dx*dx+dy*dy<.20)c='#252525';else if(dx*dx+dy*dy<.52)c=pick(r,['#2e2e2e','#363636']);else c=pick(r,['#393c36','#494b3f','#5c5c5c']);out[at(cx+x,cy+y)]=c} }
  return out
 }
 if(kind==='copper') {
  const clumps=[[1,2,4,3],[7,1,3,3],[12,4,3,3],[3,7,4,3],[9,8,4,3],[1,12,3,3],[12,13,3,2]]
  for(let n=0;n<clumps.length;n++){const [cx,cy,w,h]=clumps[n];for(let y=0;y<h;y++)for(let x=0;x<w;x++){const dx=(x+.5-w/2)/(w/2),dy=(y+.5-h/2)/(h/2);if(dx*dx+dy*dy<1.1)out[at(cx+x,cy+y)]=pick(r,['#c16746','#e0734d','#f38268','#3a7663','#599581','#4fba98','#818058'])}}
  return out
 }
 if(kind==='iron') {
  const clumps=[[1,2,6,2],[9,1,5,3],[4,6,7,3],[1,11,6,2],[10,10,5,3],[7,14,5,2]]
  for(const [cx,cy,w,h] of clumps)for(let y=0;y<h;y++)for(let x=0;x<w;x++){const dx=(x+.5-w/2)/(w/2);if(Math.abs(dx)<.98&&(y===0||Math.abs(dx)<.78||r()<.72))out[at(cx+x,cy+y)]=y===h-1?pick(r,['#77674f','#887455','#af8e77']):pick(r,['#d8af93','#e2c0aa','#af8e77'])}
  return out
 }
 if(kind==='gold') {
  const clumps=[[1,2,4,4],[7,1,4,4],[12,5,4,4],[3,9,5,4],[9,12,4,3]]
  for(const [cx,cy,w,h] of clumps)for(let y=0;y<h;y++)for(let x=0;x<w;x++){const dx=(x+.5-w/2)/(w/2),dy=(y+.5-h/2)/(h/2),d=dx*dx+dy*dy;if(d<1.15){const c=d<.25?(r()<.20?'#ffffb5':'#fcee4b'):d<.76?'#eb9d0e':'#9c7020';out[at(cx+x,cy+y)]=c}}
  return out
 }
 if(kind==='redstone') {
  const dashes=[[1,2,4],[7,1,3],[12,4,4],[3,6,5],[9,8,4],[1,11,4],[7,13,5],[13,14,3],[5,4,3]]
  for(const [x0,y0,len] of dashes){for(let x=x0-1;x<x0+len+1;x++)for(let y=y0-1;y<=y0+1;y++)if(r()<.38)out[at(x,y)]=pick(r,['#938c8c','#695c5c','#bf9393']);for(let x=0;x<len;x++){out[at(x0+x,y0)]=pick(r,['#960606','#f71c1c','#fd5e5e','#ff8989']);if(x>0&&r()<.48)out[at(x0+x,y0+1)]=pick(r,['#960606','#ca0707','#f71c1c'])}}
  return out
 }
 if(kind==='emerald') {
  const gems=[[2,2],[8,1],[13,4],[4,8],[10,9],[6,13]]
  for(const [cx,cy] of gems){for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++){const d=Math.abs(x)+Math.abs(y);if(d===2&&r()<.72)out[at(cx+x,cy+y)]='#526b50'}for(const [x,y,c] of [[0,0,'#17dd62'],[0,-1,'#41f384'],[-1,0,'#17c544'],[1,0,'#17c544'],[0,1,'#007b18']])out[at(cx+x,cy+y)]=c;out[at(cx,cy-1)]='#d9ffeb'}
  return out
 }
 if(kind==='lapis') {
  const core=new Set(), rows=[[2,5],[3,7],[2,7],[3,8],[4,9],[3,8],[2,7],[3,9],[4,10],[6,11]];rows.forEach(([a,b],y)=>{for(let x=a;x<=b;x++)if(r()<.86)core.add(at(x,y+2))})
  for(const [cx,cy,w,h] of [[1,12,3,3],[12,2,3,3],[0,7,2,3],[11,12,3,3]])for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(r()<.66)core.add(at(cx+x,cy+y))
  const colors=['#446fdc','#6995f4','#1044ac','#16448d','#1034bd','#1855bd'];for(const i of core)out[i]=pick(r,colors)
  return out
 }
 if(kind==='diamond') {
  const clumps=[[1,2],[7,1],[12,5],[3,9],[9,12],[13,1],[1,13]]
  for(const [cx,cy] of clumps){for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++)if(Math.abs(x)+Math.abs(y)<2&&r()<.8)out[at(cx+x,cy+y)]=deep?pick(r,['#648a8c','#617977','#314040']):'#8dadb1';for(const [x,y] of [[0,0],[1,0],[0,1],[-1,0],[0,-1]])if(r()<.76)out[at(cx+x,cy+y)]=pick(r,['#77e7d1','#1ed0d6','#239698','#148f92']);if(r()<.42)out[at(cx,cy)]='#d5fff6'}
  return out
 }
 return out
}
export const coalOre=(s=71)=>oreTexture('coal',s)
export const copperOre=(s=78)=>oreTexture('copper',s)
export const ironOre=(s=72)=>oreTexture('iron',s)
export const goldOre=(s=73)=>oreTexture('gold',s)
export const redstoneOre=(s=74)=>oreTexture('redstone',s)
export const emeraldOre=(s=79)=>oreTexture('emerald',s)
export const lapisOre=(s=75)=>oreTexture('lapis',s)
export const diamondOre=(s=76)=>oreTexture('diamond',s)
export const deepslateDiamondOre=(s=77)=>oreTexture('diamond',s,true)
const BARK=['#745a36','#917142','#5f4a2b','#4c3d26','#382b18','#987849']
export function oakLog(seed=81){const r=rng(seed),px=Array(256);let shade=Array.from({length:16},()=>pick(r,BARK));for(let y=0;y<16;y++){for(let x=0;x<16;x++){if(y===0||r()<.2){const step=r()<.35?0:(r()<.5?1:-1);shade[x]=BARK[(BARK.indexOf(shade[x])+step+BARK.length)%BARK.length]}px[at(x,y)]=shade[x]}}return px}
const PLANK=['#b8945f','#af8f55','#9f844d','#c29d62','#67502c','#7e6237','#967441']
export function oakPlanks(seed=83){const r=rng(seed),px=[];const joints=[3,11,6,13];for(let y=0;y<16;y++){const board=y>>2,row=y%4,joint=joints[board];for(let x=0;x<16;x++){if(row===3)px.push(PLANK[4]);else if(x===joint)px.push(PLANK[5]);else{const grain=r()<.12;px.push(grain?PLANK[6]:pick(r,[PLANK[0],PLANK[1],PLANK[2],PLANK[3]]))}}}return px}
export function oakLeaves(seed=82){const r=rng(seed),grey=['#686468','#777577','#989998','#b9bcb9'],px=Array(256);const centers=[[2,2],[7,2],[12,3],[4,7],[10,7],[2,12],[7,12],[13,12]];for(let y=0;y<16;y++)for(let x=0;x<16;x++){let d=99;for(const [cx,cy] of centers)d=Math.min(d,Math.abs(x-cx)+Math.abs(y-cy));if(d>3||d===3&&r()<.78)px[at(x,y)]='';else{const g=d<1.5?pick(r,[grey[0],grey[1],grey[1]]):pick(r,[grey[1],grey[2],grey[3]]);const n=parseInt(g.slice(1,3),16);px[at(x,y)]=`rgb(${Math.round(n*119/255)},${Math.round(n*171/255)},${Math.round(n*47/255)})`}}return px}
export function torch(){const px=Array(256).fill('');const wood=['#9f7f50','#6d5736','#55452e','#957546','#423522','#3d301d','#3b2e1b','#372a17'];for(let y=6;y<16;y++){px[at(7,y)]=wood[(y+1)%wood.length];px[at(8,y)]=wood[(y+3)%wood.length]}for(const [x,y,c] of [[7,5,'#ffd800'],[8,5,'#ff8f00'],[7,4,'#ffff97'],[8,4,'#ffffff']])px[at(x,y)]=c;return px}
export const TEXTURES=[['grass_block_top',grassTop,'Grass_Block'],['grass_block_side',grassSide,'Grass_Block'],['dirt',dirt,'Dirt'],['stone',stone,'Stone'],['cobblestone',cobblestone,'Cobblestone'],['coal_ore',coalOre,'Coal_Ore'],['copper_ore',copperOre,'Copper_Ore'],['iron_ore',ironOre,'Iron_Ore'],['gold_ore',goldOre,'Gold_Ore'],['redstone_ore',redstoneOre,'Redstone_Ore'],['emerald_ore',emeraldOre,'Emerald_Ore'],['lapis_ore',lapisOre,'Lapis_Lazuli_Ore'],['diamond_ore',diamondOre,'Diamond_Ore'],['deepslate',deepslate,'Deepslate'],['deepslate_diamond_ore',deepslateDiamondOre,'Diamond_Ore'],['bedrock',bedrock,'Bedrock'],['oak_log',oakLog,'Log'],['oak_leaves',oakLeaves,'Leaves'],['oak_planks',oakPlanks,'Planks'],['torch',torch,'Torch']]

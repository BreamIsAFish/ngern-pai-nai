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
export function stone(seed=11) { const r=rng(seed),px=Array(256).fill(STONE[0]); for(let y=0;y<16;y++){let x=Math.floor(r()*3);while(x<16){const len=2+Math.floor(r()*5),c=pick(r,[STONE[0],STONE[1],STONE[2],STONE[3]]);for(let xx=x;xx<Math.min(16,x+len);xx++)px[at(xx,y)]=c;x+=len+1+Math.floor(r()*3)}} return px }
export function dirt(seed=21) { const px=fillCounts(seed,[[DIRT[0],107],[DIRT[1],68],[DIRT[2],39],[DIRT[3],35],['#878787',4],['#6c6c6c',3]]); return px }
const tint = ([r,g,b], f) => `rgb(${Math.round(r*f)},${Math.round(g*f)},${Math.round(b*f)})`
const PLAINS_GRASS=[145,189,89], OAK_LEAVES=[119,171,47]
export function grassTop(seed=31) { const r=rng(seed), field=patches(seed,['#777777','#818181','#888888','#8f8f8f','#979797','#a0a0a0'],[22,42,62,58,46,26]); return field.map(c=>{const v=parseInt(c.slice(1,3),16); return `rgb(${Math.round(v*145/255)},${Math.round(v*189/255)},${Math.round(v*89/255)})`}) }
export function grassSide(seed=41) { const r=rng(seed),px=dirt(seed+5),green=['#5f9f35','#6cac42','#74b44a','#76b64c','#73b349','#66a63c'];const depth=Array.from({length:16},()=>1+Math.floor(r()*4));return px.map((c,i)=>{const x=i%16,y=i>>4;if(y<depth[x])return pick(r,green);if(y===depth[x]&&r()<.35)return pick(r,green);return c}) }
const COB=['#888788','#616161','#6e6d6d','#a6a6a6','#b5b5b5','#525252']
export function cobblestone(seed=67) { const r=rng(seed),centers=[];for(let gy=-1;gy<6;gy++)for(let gx=-1;gx<6;gx++)centers.push([gx*4.5+(gy%2)*2+(r()-.5)*1.5,gy*4+(r()-.5)*1.2]);return Array.from({length:256},(_,i)=>{const x=i%16+.5,y=(i>>4)+.5;let best=99,second=99,bi=0;centers.forEach(([a,b],j)=>{const d=Math.hypot((x-a)*.88,(y-b)*1.02);if(d<best){second=best;best=d;bi=j}else if(d<second)second=d});if(second-best<.8)return pick(r,['#525252','#616161','#525252']);const dx=x-centers[bi][0],dy=y-centers[bi][1];if(dx+dy<-.35)return pick(r,['#b5b5b5','#a6a6a6']);return pick(r,['#888788','#888788','#6e6d6d','#a6a6a6'])}) }
const DEEP=['#515151','#3d3d43','#646464','#2f2f37','#797979']
export function deepslate(seed=51) { const r=rng(seed),px=Array(256).fill(DEEP[1]),tones=[DEEP[0],DEEP[0],DEEP[0],DEEP[1],DEEP[1],DEEP[1],DEEP[2],DEEP[2],DEEP[3],DEEP[4]];for(let y=0;y<16;y++){let x=0;while(x<16){const len=2+Math.floor(r()*5),h=r()<.16?2:1,c=pick(r,tones);for(let yy=y;yy<Math.min(16,y+h);yy++)for(let xx=x;xx<Math.min(16,x+len);xx++)px[at(xx,yy)]=c;x+=len}if(r()<.28)px[at(Math.floor(r()*16),y)]=DEEP[4]}return px }
const BED=['#333333','#575757','#979797','#636363','#222222']
export function bedrock(seed=61) { const r=rng(seed),px=patches(seed,BED,[88,59,49,42,18]);for(let n=0;n<18;n++){const x=Math.floor(r()*15),y=Math.floor(r()*16),c=pick(r,BED);px[at(x,y)]=c;px[at(x+1,y)]=c}return px }
const OREBASE=['#7f7f7f','#747474','#8f8f8f','#686868']
const BASE_COUNTS=[118,71,50,17]
function oreTexture(kind,seed,deep=false) {
 const r=rng(seed), base=deep?patches(seed+300,DEEP,[78,70,58,26,24]):patches(seed+300,OREBASE,BASE_COUNTS), out=base.slice()
 if(kind==='coal') {
  const clumps=[[[1,0],[2,0],[3,0],[4,0],[0,1],[1,1],[2,1],[3,1],[4,1],[5,1],[0,2],[1,2],[2,2],[3,2],[4,2],[5,2],[1,3],[2,3],[3,3],[4,3],[5,3],[2,4],[3,4],[4,4],[5,4],[3,5],[4,5]],[[0,0],[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[3,1],[4,1],[1,2],[2,2],[3,2]],[[0,0],[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[3,1],[2,2],[3,2]],[[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[3,1],[4,1],[1,2],[2,2],[3,2]],[[0,0],[1,0],[1,1]],[[0,0],[1,0],[2,0]]],places=[[1,1],[9,1],[10,8],[2,11],[7,7],[13,13]]
  for(let n=0;n<clumps.length;n++){const [cx,cy]=places[n],cells=clumps[n],set=new Set(cells.map(([x,y])=>`${x},${y}`));for(const [x,y] of cells){const rim=[[0,-1],[-1,0],[1,0],[0,1]].some(([dx,dy])=>!set.has(`${x+dx},${y+dy}`))&&r()<.34;out[at(cx+x,cy+y)]=rim?'#5c5c5c':pick(r,['#252525','#2e2e2e','#2e2e2e','#363636','#393c36','#494b3f'])}}
  return out
 }
 if(kind==='copper') {
  const patches=[[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[3,1],[0,2],[1,2],[2,2],[3,2],[1,3],[2,3]],[[0,0],[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[3,1],[1,2],[2,2],[3,2]],[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[3,1],[1,2],[2,2],[3,2],[2,3]],[[0,0],[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[3,1],[0,2],[1,2],[2,2],[3,2]],[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[3,1],[0,2],[1,2],[2,2],[3,2],[2,3]],[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[3,1],[1,2],[2,2],[3,2]]],places=[[0,1],[6,1],[12,4],[2,7],[9,9],[5,12]]
  for(let n=0;n<patches.length;n++){const [cx,cy]=places[n];for(const [x,y] of patches[n]){let c;if(x===2&&y%2===1)c='#818058';else if(x<2)c=pick(r,['#c16746','#e0734d','#f38268']);else c=pick(r,['#3a7663','#599581','#4fba98']);out[at(cx+x,cy+y)]=c}}
  return out
 }
 if(kind==='iron') {
  const clumps=[[1,2,6,2],[9,1,5,3],[4,6,7,3],[1,11,6,2],[10,10,5,3],[7,14,5,2]]
  for(const [cx,cy,w,h] of clumps)for(let y=0;y<h;y++)for(let x=0;x<w;x++){const dx=(x+.5-w/2)/(w/2);if(Math.abs(dx)<.98&&(y===0||Math.abs(dx)<.78||r()<.72))out[at(cx+x,cy+y)]=y===h-1?pick(r,['#77674f','#887455','#af8e77']):pick(r,['#d8af93','#e2c0aa','#af8e77'])}
  return out
 }
 if(kind==='gold') {
  const nuggets=[[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[3,1],[1,2],[2,2],[3,2]],[[0,0],[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[1,2],[2,2],[3,2]],[[0,0],[1,0],[2,0],[1,1],[2,1],[3,1],[0,2],[1,2],[2,2],[3,2],[2,3]],[[0,0],[1,0],[2,0],[3,0],[1,1],[2,1],[3,1],[1,2],[2,2],[3,2],[4,2]],[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[3,1],[1,2],[2,2],[3,2]]]
  const places=[[1,1],[8,2],[11,8],[4,11],[10,12]]
  for(let n=0;n<nuggets.length;n++){const [cx,cy]=places[n],cells=nuggets[n],set=new Set(cells.map(([x,y])=>`${x},${y}`));for(const [x,y] of cells){for(const [dx,dy] of [[0,-1],[-1,0],[1,0],[0,1]])if(!set.has(`${x+dx},${y+dy}`))out[at(cx+x+dx,cy+y+dy)]=pick(r,['#a2a2a2','#5c5c5c']);const top=y===0||!set.has(`${x},${y-1}`),bottom=y===Math.max(...cells.map(p=>p[1]))||!set.has(`${x},${y+1}`);out[at(cx+x,cy+y)]=top?pick(r,['#fcee4b','#ffffb5']):bottom?pick(r,['#9c7020','#eb9d0e']):'#eb9d0e'}}
  return out
 }
 if(kind==='redstone') {
  const groups=[{x:1,y:2,rows:[[2,3],[0,5],[1,3]]},{x:10,y:4,rows:[[0,4],[1,5],[2,3]]},{x:3,y:10,rows:[[1,3],[0,6],[2,3]]},{x:8,y:13,rows:[[0,3],[1,5]]}]
  for(const g of groups){const max=Math.max(...g.rows.map(([a,b])=>a+b));for(let y=-1;y<=g.rows.length;y++)for(let x=-1;x<=max;x++)if(r()<.58)out[at(g.x+x,g.y+y)]=pick(r,['#938c8c','#bf9393','#695c5c']);for(let y=0;y<g.rows.length;y++){const [a,b]=g.rows[y];for(let x=a;x<a+b;x++){const edge=x===a||x===a+b-1;out[at(g.x+x,g.y+y)]=y===0?pick(r,['#fd5e5e','#ff8989','#f71c1c']):edge||y===g.rows.length-1?pick(r,['#960606','#c60404','#ca0707']):pick(r,['#f71c1c','#ff0000','#f71c1c'])}}}
  return out
 }
 if(kind==='emerald') {
  const gems=[[1,1],[7,1],[12,4],[3,8],[9,9],[6,12]]
  for(const [cx,cy] of gems){const body=[];for(let y=0;y<4;y++)for(let x=0;x<4;x++){body.push([x,y]);out[at(cx+x,cy+y)]=y===0?pick(r,['#41f384','#d9ffeb','#17dd62']):y===3?pick(r,['#007b18','#17c544']):pick(r,['#17dd62','#17c544'])}for(let y=-1;y<=4;y++)for(let x=-1;x<=4;x++)if((x===-1||x===4||y===-1||y===4)&&r()<.72)out[at(cx+x,cy+y)]='#526b50'}
  return out
 }
 if(kind==='lapis') {
  const core=new Set(), rows=[[2,5],[3,7],[2,7],[3,8],[4,9],[3,8],[2,7],[3,9],[4,10],[6,11]];rows.forEach(([a,b],y)=>{for(let x=a;x<=b;x++)if(r()<.86)core.add(at(x,y+2))})
  for(const [cx,cy,w,h] of [[1,12,3,3],[12,2,3,3],[0,7,2,3],[11,12,3,3]])for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(r()<.66)core.add(at(cx+x,cy+y))
  const colors=['#446fdc','#6995f4','#1044ac','#16448d','#1034bd','#1855bd'];for(const i of core)out[i]=pick(r,colors)
  return out
 }
 if(kind==='diamond') {
  const shapes=[[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[1,2]],[[0,0],[1,0],[2,0],[1,1],[2,1],[3,1]],[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[2,2],[3,2]],[[0,0],[1,0],[1,1],[2,1],[3,1],[2,2],[3,2]],[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[1,2]]]
  const places=[[1,1],[8,2],[12,7],[3,11],[10,13]], bright=['#77e7d1','#1ed0d6','#239698']
  for(let n=0;n<shapes.length;n++){const [cx,cy]=places[n],cells=shapes[n],set=new Set(cells.map(([x,y])=>`${x},${y}`)),halo=deep?['#648a8c','#617977','#314040']:['#8dadb1'];for(const [x,y] of cells){for(const [dx,dy] of [[0,-1],[-1,0],[1,0],[0,1]])if(!set.has(`${x+dx},${y+dy}`))out[at(cx+x+dx,cy+y+dy)]=pick(r,halo);out[at(cx+x,cy+y)]=pick(r,bright)}out[at(cx+cells[0][0],cy+cells[0][1])]='#d5fff6';if(n%2===0)out[at(cx+cells[2][0],cy+cells[2][1])]='#d5fff6'}
  return out
 }
 return out
}
export const coalOre=(s=71)=>oreTexture('coal',s)
export function copperOre(s=78) {
 const r=rng(s),out=patches(s+300,OREBASE,BASE_COUNTS).slice()
 const clusters=[
  [[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[3,1],[1,2],[2,2]],
  [[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[3,1],[4,1],[1,2],[2,2],[3,2]],
  [[0,0],[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[1,2],[2,2],[3,2],[2,3]],
  [[0,0],[1,0],[2,0],[3,0],[4,0],[0,1],[1,1],[2,1],[3,1],[1,2],[2,2],[3,2]],
  [[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[3,1],[4,1],[1,2],[2,2],[3,2],[2,3]],
  [[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[3,1],[1,2],[2,2],[3,2]]
 ], places=[[1,1],[8,1],[12,4],[2,8],[8,10],[3,13]]
 const orange=['#c16746','#e0734d','#e0734d','#f38268'],teal=['#3a7663','#599581','#599581','#4fba98']
 for(let n=0;n<clusters.length;n++) {
  const [cx,cy]=places[n],cells=clusters[n],set=new Set(cells.map(([x,y])=>`${x},${y}`))
  for(const [x,y] of cells) {
   for(const [dx,dy] of [[0,-1],[-1,0],[1,0],[0,1]]) if(!set.has(`${x+dx},${y+dy}`)) out[at(cx+x+dx,cy+y+dy)]=pick(r,['#818058','#a2a2a2','#5c5c5c'])
   const split=x<2 || (x===2 && y%2===0)
   out[at(cx+x,cy+y)]=pick(r,split?orange:teal)
  }
 }
 return out
}
export const ironOre=(s=72)=>oreTexture('iron',s)
export function goldOre(s=73) {
 const r=rng(s),out=patches(s+300,OREBASE,BASE_COUNTS).slice()
 const nuggets=[
  [[2,0],[3,0],[4,0],[1,1],[2,1],[3,1],[4,1],[5,1],[0,2],[1,2],[2,2],[3,2],[4,2],[5,2],[1,3],[2,3],[3,3],[4,3],[3,4]],
  [[1,0],[2,0],[3,0],[4,0],[0,1],[1,1],[2,1],[3,1],[4,1],[1,2],[2,2],[3,2],[4,2],[3,3]],
  [[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[3,1],[4,1],[1,2],[2,2],[3,2],[4,2],[2,3],[3,3]],
  [[1,0],[2,0],[3,0],[4,0],[0,1],[1,1],[2,1],[3,1],[4,1],[5,1],[1,2],[2,2],[3,2],[4,2],[2,3],[3,3]],
  [[0,0],[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[1,2],[2,2],[3,2],[2,3]]
 ], places=[[0,1],[9,1],[11,7],[2,10],[8,12]]
 for(let n=0;n<nuggets.length;n++) {
  const [cx,cy]=places[n],cells=nuggets[n],set=new Set(cells.map(([x,y])=>`${x},${y}`))
  const maxX=Math.max(...cells.map(([x])=>x)),maxY=Math.max(...cells.map(([,y])=>y))
  for(const [x,y] of cells) {
   for(const [dx,dy] of [[0,-1],[-1,0],[1,0],[0,1]]) if(!set.has(`${x+dx},${y+dy}`)) out[at(cx+x+dx,cy+y+dy)]=pick(r,['#a2a2a2','#5c5c5c'])
   const upperLeft=x/maxX+y/maxY<=.55
   const lowerRight=(!set.has(`${x+1},${y}`)||!set.has(`${x},${y+1}`))&&x/maxX+y/maxY>.75
   out[at(cx+x,cy+y)]=upperLeft?pick(r,r()<.16?['#ffffb5']:['#fcee4b']):lowerRight?'#9c7020':'#eb9d0e'
  }
 }
 return out
}
export const redstoneOre=(s=74)=>oreTexture('redstone',s)
export const emeraldOre=(s=79)=>oreTexture('emerald',s)
export const lapisOre=(s=75)=>oreTexture('lapis',s)
export const diamondOre=(s=76)=>oreTexture('diamond',s)
export const deepslateDiamondOre=(s=77)=>oreTexture('diamond',s,true)
const BARK=['#745a36','#917142','#5f4a2b','#4c3d26','#382b18','#987849']
export function oakLog(seed=81){
 const r=rng(seed),counts=[[BARK[1],42],[BARK[2],38],[BARK[3],37],[BARK[4],19],[BARK[5],12]]
 for(let attempt=0;attempt<256;attempt++){
  const segments=[]
  for(const [color,count] of counts){let left=count;while(left){let len=Math.min(left,2+Math.floor(r()*5));if(left-len===1)len--;segments.push([color,len]);left-=len}}
  for(let i=segments.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[segments[i],segments[j]]=[segments[j],segments[i]]}
  const px=Array(256).fill(BARK[0]),used=new Uint8Array(256);let ok=true
  for(const [color,len] of segments){let placed=false;for(let tries=0;tries<512&&!placed;tries++){const x=Math.floor(r()*16),start=Math.floor(r()*16),cells=Array.from({length:len},(_,n)=>at(x,start+n));if(cells.some(i=>used[i]))continue;if(cells.some(i=>{const y=i>>4;return (used[at(x-1,y)]&&px[at(x-1,y)]===color)||(used[at(x+1,y)]&&px[at(x+1,y)]===color)||(used[at(x,y-1)]&&px[at(x,y-1)]===color)||(used[at(x,y+1)]&&px[at(x,y+1)]===color)}))continue;for(const i of cells){px[i]=color;used[i]=1}placed=true}if(!placed){ok=false;break}}
  if(ok)return px
 }
 return Array(256).fill(BARK[0])
}
const PLANK=['#b8945f','#af8f55','#9f844d','#c29d62','#67502c','#7e6237','#967441']
export function oakPlanks(seed=83){const r=rng(seed),px=[];for(let y=0;y<16;y++)for(let x=0;x<16;x++){const board=x>>2,col=x%4;if(col===3)px.push(PLANK[5]);else if(y%4===3)px.push(PLANK[4]);else{const grain=r()<.12;px.push(grain?PLANK[6]:pick(r,[PLANK[0],PLANK[1],PLANK[2],PLANK[3]]))}}return px}
export function oakLeaves(seed=82){const r=rng(seed),grey=['#686468','#777577','#989998','#b9bcb9'],px=Array(256),centers=[[1,1],[6,3],[12,1],[3,7],[9,6],[14,9],[1,13],[7,12],[12,14]],scores=[];for(let y=0;y<16;y++)for(let x=0;x<16;x++){let d=99;for(const [cx,cy] of centers)d=Math.min(d,Math.hypot((x-cx)*.9,y-cy));scores.push([4.1-d+r()*1.7,at(x,y),d])}scores.sort((a,b)=>b[0]-a[0]);const filled=new Set(scores.slice(0,172).map(v=>v[1])),holes=new Set();for(const [,i,d] of scores.slice(0,172))if(d<2.6&&holes.size<18&&r()<.22)holes.add(i);for(const [score,i,d] of scores)if(filled.size<190&&!filled.has(i)&&holes.size>0){filled.add(i);holes.delete(i)}for(const [score,i,d] of scores){if(!filled.has(i)||holes.has(i)){px[i]='';continue}const g=d>2.7?pick(r,[grey[0],grey[0],grey[1]]):d>1.7?pick(r,[grey[1],grey[2]]):pick(r,[grey[2],grey[3]]),n=parseInt(g.slice(1,3),16);px[i]=`rgb(${Math.round(n*119/255)},${Math.round(n*171/255)},${Math.round(n*47/255)})`}return px}
export function torch(){const px=Array(256).fill('');const wood=['#9f7f50','#6d5736','#55452e','#957546','#423522','#3d301d','#3b2e1b','#372a17'];for(let y=6;y<16;y++){px[at(7,y)]=wood[(y+1)%wood.length];px[at(8,y)]=wood[(y+3)%wood.length]}for(const [x,y,c] of [[7,5,'#ffd800'],[8,5,'#ff8f00'],[7,4,'#ffff97'],[8,4,'#ffffff']])px[at(x,y)]=c;return px}
export const TEXTURES=[['grass_block_top',grassTop,'Grass_Block'],['grass_block_side',grassSide,'Grass_Block'],['dirt',dirt,'Dirt'],['stone',stone,'Stone'],['cobblestone',cobblestone,'Cobblestone'],['coal_ore',coalOre,'Coal_Ore'],['copper_ore',copperOre,'Copper_Ore'],['iron_ore',ironOre,'Iron_Ore'],['gold_ore',goldOre,'Gold_Ore'],['redstone_ore',redstoneOre,'Redstone_Ore'],['emerald_ore',emeraldOre,'Emerald_Ore'],['lapis_ore',lapisOre,'Lapis_Lazuli_Ore'],['diamond_ore',diamondOre,'Diamond_Ore'],['deepslate',deepslate,'Deepslate'],['deepslate_diamond_ore',deepslateDiamondOre,'Diamond_Ore'],['bedrock',bedrock,'Bedrock'],['oak_log',oakLog,'Log'],['oak_leaves',oakLeaves,'Leaves'],['oak_planks',oakPlanks,'Planks'],['torch',torch,'Torch']]

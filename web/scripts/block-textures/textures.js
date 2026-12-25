// Original 16x16 block textures, drawn in Minecraft's style (own pixel layouts, game palettes).
// Each block uses the best of our generator rounds: v1 (first redraw), r2 and r3 (palette-matched redraws).
import * as v1 from './gen/v1.js'
import * as r2 from './gen/r2.js'
import * as r3 from './gen/r3.js'

const from = (mod) => Object.fromEntries(mod.TEXTURES.map(([name, f, wiki]) => [name, [f, wiki]]))
const S = { v1: from(v1), r2: from(r2), r3: from(r3) }
const CHOICE = {
  grass_block_top: 'r3', grass_block_side: 'r3', dirt: 'r3', stone: 'r3', cobblestone: 'v1',
  coal_ore: 'r3', copper_ore: 'r3', iron_ore: 'r3', gold_ore: 'r3', redstone_ore: 'r3',
  emerald_ore: 'r2', lapis_ore: 'r3', diamond_ore: 'r3', deepslate: 'r3', deepslate_diamond_ore: 'r3',
  bedrock: 'r3', oak_log: 'r3', oak_leaves: 'r3', oak_planks: 'r2', torch: 'r3',
}
export const TEXTURES = Object.entries(CHOICE).map(([name, src]) => [name, ...S[src][name]])

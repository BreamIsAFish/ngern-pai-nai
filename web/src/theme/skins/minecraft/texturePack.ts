import { unzip, type Unzipped } from 'fflate'

// Minecraft skin: textures loaded from the user's own Minecraft files (the client .jar or a
// resource-pack .zip). Only the block textures the skin draws are kept, in IndexedDB on the
// device. Nothing from the game ships with the app; without an import the drawn textures are used.

const BLOCK_DIR = 'assets/minecraft/textures/block/'

/** The skin's texture keys and the game file each one comes from. */
export const PACK_FILES = {
  grass: 'grass_block_side',
  grassTop: 'grass_block_top',
  dirt: 'dirt',
  stone: 'stone',
  cobblestone: 'cobblestone',
  deep: 'deepslate',
  bedrock: 'bedrock',
  coal: 'coal_ore',
  copper: 'copper_ore',
  iron: 'iron_ore',
  gold: 'gold_ore',
  redstone: 'redstone_ore',
  emerald: 'emerald_ore',
  lapis: 'lapis_ore',
  diamond: 'diamond_ore',
  deepDiamond: 'deepslate_diamond_ore',
  leaves: 'oak_leaves',
  log: 'oak_log',
  planks: 'oak_planks',
  torch: 'torch',
  itemFrame: 'item_frame',
} as const
export type PackKey = keyof typeof PACK_FILES

/** Grass tops and leaves are grey in the game files; the game tints them by biome. Plains colours. */
const TINTS: Partial<Record<PackKey, [number, number, number]>> = {
  grassTop: [0x91, 0xbd, 0x59],
  leaves: [0x77, 0xab, 0x2f],
}

export interface PackInfo { version: string; count: number; loadedAt: string }
export interface StoredPack { info: PackInfo; files: Partial<Record<PackKey, Uint8Array>> }

const wanted = new Map(Object.entries(PACK_FILES).map(([key, file]) => [`${file}.png`, key as PackKey]))

/** Finds the block folder anywhere in the archive (a resource pack may sit inside one top folder). */
function keyFor(path: string): PackKey | undefined {
  const at = path.lastIndexOf(BLOCK_DIR)
  if (at < 0) return undefined
  const name = path.slice(at + BLOCK_DIR.length)
  return name.includes('/') ? undefined : wanted.get(name)
}

function unzipSome(bytes: Uint8Array): Promise<Unzipped> {
  return new Promise((resolve, reject) => unzip(bytes, {
    filter: (file) => keyFor(file.name) !== undefined || /(^|\/)(version\.json|pack\.mcmeta)$/.test(file.name),
  }, (error, files) => error ? reject(error) : resolve(files)))
}

function versionOf(files: Unzipped, fallback: string): string {
  const text = (name: string) => {
    const path = Object.keys(files).find((p) => p === name || p.endsWith(`/${name}`))
    return path ? new TextDecoder().decode(files[path]) : undefined
  }
  try {
    const version = text('version.json')
    if (version) { const parsed = JSON.parse(version); return `Minecraft ${parsed.name ?? parsed.id}` }
    const meta = text('pack.mcmeta')
    if (meta) {
      const description = JSON.parse(meta)?.pack?.description
      if (typeof description === 'string' && description.trim()) return description.trim().slice(0, 60)
    }
  } catch { /* fall through to the file name */ }
  return fallback
}

/** Reads a .jar or .zip and keeps only the textures the skin uses. */
export async function readPack(bytes: Uint8Array, fileName: string): Promise<StoredPack> {
  const files = await unzipSome(bytes)
  const picked: Partial<Record<PackKey, Uint8Array>> = {}
  for (const [path, data] of Object.entries(files)) {
    const key = keyFor(path)
    if (key) picked[key] = data
  }
  const count = Object.keys(picked).length
  if (count === 0) throw new Error('No Minecraft block textures found in this file. Choose the Minecraft .jar or a resource pack .zip.')
  return { info: { version: versionOf(files, fileName), count, loadedAt: new Date().toISOString() }, files: picked }
}

// ---- IndexedDB storage ----
const DB = 'ngern-minecraft-textures', STORE = 'pack', KEY = 'current'

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1)
    open.onupgradeneeded = () => open.result.createObjectStore(STORE)
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
}
async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await db()
  return new Promise((resolve, reject) => {
    const request = work(database.transaction(STORE, mode).objectStore(STORE))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }).finally(() => database.close()) as Promise<T>
}
export const savePack = (pack: StoredPack) => run('readwrite', (s) => s.put(pack, KEY))
export const clearPack = () => run('readwrite', (s) => s.delete(KEY))
export async function loadPack(): Promise<StoredPack | undefined> {
  try { return await run<StoredPack | undefined>('readonly', (s) => s.get(KEY)) } catch { return undefined }
}

// ---- Decoded textures, used by the background and the CSS textures ----
let decoded: Partial<Record<PackKey, HTMLCanvasElement>> = {}
let current: PackInfo | undefined
export const CHANGE_EVENT = 'npn-minecraft-textures'
export const importedTexture = (key: PackKey) => decoded[key]
export const importedInfo = () => current

/** Decodes a PNG to a 16x16 canvas: first frame of animated strips, nearest-pixel for bigger packs, tinted where the game tints. */
async function decode(key: PackKey, data: Uint8Array): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(new Blob([data as BlobPart], { type: 'image/png' }))
  const side = bitmap.width
  const canvas = document.createElement('canvas')
  canvas.width = 16
  canvas.height = 16
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(bitmap, 0, 0, side, side, 0, 0, 16, 16)
  bitmap.close()
  const tint = TINTS[key]
  if (tint) {
    const image = ctx.getImageData(0, 0, 16, 16)
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i] = image.data[i] * tint[0] / 255
      image.data[i + 1] = image.data[i + 1] * tint[1] / 255
      image.data[i + 2] = image.data[i + 2] * tint[2] / 255
    }
    ctx.putImageData(image, 0, 0)
  }
  return canvas
}

/** Applies a pack (or none) and tells the background and CSS to redraw. */
export async function applyPack(pack: StoredPack | undefined) {
  const next: Partial<Record<PackKey, HTMLCanvasElement>> = {}
  if (pack) {
    await Promise.all(Object.entries(pack.files).map(async ([key, data]) => {
      try { next[key as PackKey] = await decode(key as PackKey, data!) } catch { /* keep the drawn texture */ }
    }))
  }
  decoded = next
  current = pack?.info
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { readPack } from './texturePack'

// Tiny stand-in bytes: readPack only picks files, it does not decode them.
const fake = (name: string) => strToU8(`png:${name}`)

describe('readPack', () => {
  it('keeps only the block textures the skin uses and reads the game version', async () => {
    const jar = zipSync({
      'version.json': strToU8(JSON.stringify({ id: '26.4.1', name: '26.4.1' })),
      'assets/minecraft/textures/block/stone.png': fake('stone'),
      'assets/minecraft/textures/block/oak_leaves.png': fake('leaves'),
      'assets/minecraft/textures/block/acacia_log.png': fake('unused'),
      'assets/minecraft/textures/item/diamond.png': fake('item'),
      'net/minecraft/Main.class': strToU8('code'),
    })
    const pack = await readPack(jar, 'client.jar')
    expect(Object.keys(pack.files).sort()).toEqual(['leaves', 'stone'])
    expect(new TextDecoder().decode(pack.files.stone)).toBe('png:stone')
    expect(pack.info).toMatchObject({ version: 'Minecraft 26.4.1', count: 2 })
  })

  it('finds textures in a resource pack inside a top folder and uses its description', async () => {
    const zip = zipSync({
      'MyPack/pack.mcmeta': strToU8(JSON.stringify({ pack: { pack_format: 46, description: 'Faithful 32x' } })),
      'MyPack/assets/minecraft/textures/block/dirt.png': fake('dirt'),
    })
    const pack = await readPack(zip, 'pack.zip')
    expect(Object.keys(pack.files)).toEqual(['dirt'])
    expect(pack.info.version).toBe('Faithful 32x')
  })

  it('rejects a file without block textures', async () => {
    await expect(readPack(zipSync({ 'readme.txt': strToU8('hi') }), 'other.zip')).rejects.toThrow(/No Minecraft block textures/)
  })
})

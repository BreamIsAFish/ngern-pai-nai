import { useRef, useState, useSyncExternalStore } from 'react'
import Icon from '../../../ui/Icon'
import { applyPack, CHANGE_EVENT, clearPack, importedInfo, readPack, savePack } from './texturePack'

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange)
  return () => window.removeEventListener(CHANGE_EVENT, onChange)
}

/** Settings rows for the Minecraft skin: load block textures from the user's own Minecraft files. */
export default function MinecraftTextureRow() {
  const info = useSyncExternalStore(subscribe, importedInfo)
  const input = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<string>()

  const load = async (file: File) => {
    setStatus('Loading textures…')
    try {
      const pack = await readPack(new Uint8Array(await file.arrayBuffer()), file.name)
      await savePack(pack)
      await applyPack(pack)
      setStatus(undefined)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not read this file.')
    }
  }
  const remove = async () => {
    await clearPack()
    await applyPack(undefined)
    setStatus(undefined)
  }

  const detail = status ?? (info ? `${info.version} · ${info.count} textures · Tap to replace` : 'Built-in drawings · Load a .jar or .zip')
  return <>
    <button onClick={() => input.current?.click()} type="button">
      <span><Icon name="upload" /></span>
      <div><strong>Minecraft textures</strong><small>{detail}</small></div>
      <b><Icon name="chevron-right" /></b>
    </button>
    {info && <button onClick={() => void remove()} type="button">
      <span><Icon name="close" /></span>
      <div><strong>Remove imported textures</strong><small>Go back to the built-in drawings</small></div>
      <b><Icon name="chevron-right" /></b>
    </button>}
    <input accept=".jar,.zip,application/zip,application/java-archive,application/octet-stream" aria-label="Minecraft .jar or resource pack .zip" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void load(file) }} ref={input} type="file" />
  </>
}

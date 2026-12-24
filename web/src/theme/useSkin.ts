import { useSyncExternalStore } from 'react'
import { resolveSkin } from './skins'

const storageKey = 'ngern-skin'
const eventName = 'skin-change'

export function readStoredSkin() {
  try { return localStorage.getItem(storageKey) } catch { return null }
}

function subscribe(onChange: () => void) {
  window.addEventListener(eventName, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(eventName, onChange)
    window.removeEventListener('storage', onChange)
  }
}

function currentSkin() { return resolveSkin(document.documentElement.dataset.skin).id }

export async function applySkin(id: string) {
  const next = resolveSkin(id)
  document.documentElement.dataset.skin = next.id
  try { localStorage.setItem(storageKey, next.id) } catch { /* Skin still works without storage. */ }
  window.dispatchEvent(new Event(eventName))
  await next.load?.()
}

export default function useSkin() {
  const skin = useSyncExternalStore(subscribe, currentSkin, () => 'paper-butter')
  const setSkin = (id: string) => applySkin(id)
  return { skin: resolveSkin(skin), setSkin }
}

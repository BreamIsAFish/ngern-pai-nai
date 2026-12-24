import { createElement, type ComponentType } from 'react'
import Hamster from '../../ui/Hamster'
import SleepingHamster from '../../accounts/SleepingHamster'
import { Chick2D, Chick3D } from './minecraft/Chick'
import BlockWorld from './minecraft/BlockWorld'
import { installSkinTextures } from './minecraft/textures'

export type MascotPose = 'peek' | 'seed' | 'sleep'
export interface MascotProps { pose?: MascotPose; size?: number; className?: string }
export interface Skin {
  id: string
  name: string
  preview: ComponentType
  Mascot: ComponentType<MascotProps>
  CardMascot: ComponentType
  Background?: ComponentType
  load?: () => Promise<unknown>
}

function PaperPreview() { return createElement('span', { 'aria-hidden': true, className: 'skin-preview paper-skin-preview' }, '🐹') }
function MinecraftPreview() { return createElement('span', { 'aria-hidden': true, className: 'skin-preview minecraft-skin-preview' }, createElement('i')) }

function MinecraftMascot({ pose = 'peek', size = 120, className }: MascotProps) {
  return createElement('span', { 'aria-hidden': true, className: `mc-chick-slot ${className ?? ''}`, style: { width: size, height: size } },
    createElement(Chick3D, { sleeping: pose === 'sleep', u: size / 16 }))
}

function MinecraftCardMascot() {
  return createElement('span', { 'aria-hidden': true, className: 'sleeping-hamster mc-card-chick' },
    createElement('i', { className: 'hamster-z hamster-z-one' }, 'z'),
    createElement('i', { className: 'hamster-z hamster-z-two' }, 'z'),
    createElement('i', { className: 'hamster-z hamster-z-three' }, 'Z'),
    createElement('span', { className: 'mc-card-chick-2d' }, createElement(Chick2D)))
}

export const skins: Skin[] = [
  { id: 'paper-butter', name: 'Paper Butter', preview: PaperPreview, Mascot: Hamster, CardMascot: SleepingHamster },
  {
    id: 'minecraft', name: 'Minecraft', preview: MinecraftPreview, Mascot: MinecraftMascot,
    CardMascot: MinecraftCardMascot, Background: BlockWorld,
    load: async () => {
      await Promise.all([import('./minecraft/skin.css'), import('@fontsource/jersey-10'), import('@fontsource/pixelify-sans')])
      installSkinTextures()
    },
  },
]

export const defaultSkin = skins[0]

export function resolveSkin(id: string | null | undefined): Skin {
  return skins.find(skin => skin.id === id) ?? defaultSkin
}

export function selectMascot(id: string | null | undefined) { return resolveSkin(id).Mascot }
export function selectCardMascot(id: string | null | undefined) { return resolveSkin(id).CardMascot }

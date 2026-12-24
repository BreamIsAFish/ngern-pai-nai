import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import Hamster from '../../ui/Hamster'
import SleepingHamster from '../../accounts/SleepingHamster'
import Mascot from '../Mascot'
import CardMascot from '../CardMascot'
import { resolveSkin, selectCardMascot, selectMascot } from './index'
import { applySkin, readStoredSkin } from '../useSkin'

describe('skin registry', () => {
  it('resolves unknown and absent ids to paper-butter', () => {
    expect(resolveSkin('missing').id).toBe('paper-butter')
    expect(resolveSkin(null).id).toBe('paper-butter')
  })

  it('reads storage safely when localStorage throws', () => {
    const previous = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => { throw new Error('blocked') } } })
    expect(readStoredSkin()).toBeNull()
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: previous })
  })

  it('persists and applies a skin selection', async () => {
    const setItem = vi.fn()
    const previousStorage = globalThis.localStorage
    const previousWindow = globalThis.window
    const previousDocument = globalThis.document
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { setItem } })
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent: vi.fn() } })
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement: { dataset: {} } } })
    await applySkin('unknown')
    expect(document.documentElement.dataset.skin).toBe('paper-butter')
    expect(setItem).toHaveBeenCalledWith('ngern-skin', 'paper-butter')
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: previousStorage })
    Object.defineProperty(globalThis, 'window', { configurable: true, value: previousWindow })
    Object.defineProperty(globalThis, 'document', { configurable: true, value: previousDocument })
  })

  it('selects each skin mascot component', () => {
    expect(selectMascot('paper-butter')).toBe(Hamster)
    expect(selectCardMascot('paper-butter')).toBe(SleepingHamster)
    expect(selectMascot('minecraft')).toBe(resolveSkin('minecraft').Mascot)
    expect(selectCardMascot('minecraft')).toBe(resolveSkin('minecraft').CardMascot)
  })

  it('keeps paper-butter mascot call-site markup identical', () => {
    expect(renderToStaticMarkup(createElement(Mascot, { pose: 'seed', size: 80, className: 'sample' }))).toBe(renderToStaticMarkup(createElement(Hamster, { pose: 'seed', size: 80, className: 'sample' })))
    expect(renderToStaticMarkup(createElement(CardMascot))).toBe(renderToStaticMarkup(createElement(SleepingHamster)))
  })
})

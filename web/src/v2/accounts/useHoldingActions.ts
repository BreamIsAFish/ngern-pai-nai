import { useState } from 'react'
import bridge from '../bridge/client'
import type { Holding } from '../bridge/types'
import type { ReportError } from '../ui/errorDetails'
import { holdingIdFor, type HoldingInput } from './accountActions'

interface Options {
  holdings: Holding[]
  onChanged(): Promise<void> | void
  onError: ReportError
  onNotice(message: string): void
}

/** Shared holding mutations for the manager and account editor. */
export default function useHoldingActions({ holdings, onChanged, onError, onNotice }: Options) {
  const [busy, setBusy] = useState(false)
  const [trackOverride, setTrackOverride] = useState<Record<string, boolean>>({})

  const run = async (work: () => Promise<unknown>, fallback: string, done: string, afterSuccess?: () => void) => {
    setBusy(true)
    try {
      await work()
      await onChanged()
      onNotice(done)
      afterSuccess?.()
    } catch (caught) { onError(caught, fallback) }
    finally { setBusy(false) }
  }

  const save = (input: HoldingInput, holding?: Holding, afterSuccess?: () => void) => run(
    () => holding
      ? bridge.request('holdings.update', { holdingId: holding.holdingId, holding: input })
      : bridge.request('holdings.create', { holding: { ...input, holdingId: holdingIdFor(input, holdings) } }),
    'Could not save the holding.', holding ? 'Holding saved.' : `${input.name} added.`, afterSuccess)

  const archive = (holding: Holding, archived: boolean, afterSuccess?: () => void) => run(
    () => bridge.request('holdings.update', { holdingId: holding.holdingId, holding: { archived } }),
    'Could not update the holding.', archived ? 'Holding archived.' : 'Holding restored.', afterSuccess)

  const remove = (holding: Holding, afterSuccess?: () => void) => run(
    () => bridge.request('holdings.delete', { holdingId: holding.holdingId }),
    'Could not delete the holding.', 'Holding deleted.', afterSuccess)

  const toggleTrack = async (holding: Holding, trackProfit: boolean, afterSuccess?: () => void) => {
    setTrackOverride(current => ({ ...current, [holding.holdingId]: trackProfit }))
    await run(() => bridge.request('holdings.update', { holdingId: holding.holdingId, holding: { trackProfit } }),
      'Could not update the holding.', 'Holding updated.', afterSuccess)
    setTrackOverride(current => { const next = { ...current }; delete next[holding.holdingId]; return next })
  }

  return { busy, trackOverride, save, archive, remove, toggleTrack }
}

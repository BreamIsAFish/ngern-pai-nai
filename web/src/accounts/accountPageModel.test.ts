import { describe, expect, it } from 'vitest'
import type { Account, Holding, Price } from '../bridge/types'
import type { LedgerLeg } from '../ledger/engine'
import { accountPageValues, archivedHoldingVisible } from './accountPageModel'

const account: Account = { accountId: 'broker', name: 'Broker', baseCurrency: 'USD', inDefaultBoundary: false, order: 1, archived: false }
const holding: Holding = { holdingId: 'asset', accountId: 'broker', name: 'Asset', unit: 'share', priceCurrency: 'USD', archived: false, trackProfit: true }
const leg: LedgerLeg = {
  id: 'leg-1', groupId: 'group-1', date: '2026-12-01', time: '05:00:00', direction: 'ADD', accountId: 'broker', holdingId: 'asset', qty: 2,
  unitPrice: 8, priceCurrency: 'USD', category: null, note: '', tag: null, evidenceUrl: null, source: 'manual', destination: null, transactionNumber: null, dateInferred: false,
}
const prices: Price[] = [
  { date: '2026-12-01', holdingId: 'asset', price: 10, priceCurrency: 'USD', source: 'manual' },
  { date: '2026-12-01', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB', source: 'manual' },
]

describe('account page values', () => {
  it('uses latest holding prices and the shared USD/THB rate for account totals', () => {
    const result = accountPageValues(account, '2026-12-20', { holdings: [holding], legs: [leg], prices })
    expect(result.holdings[0]).toMatchObject({ qty: 2, currency: 'USD', value: 20, valueThb: 700, quote: { date: '2026-12-01', price: 10 } })
    expect(result.totalThb).toBe(700)
  })

  it('hides archived holdings until the toggle is enabled', () => {
    const archived = { ...holding, archived: true }
    expect(archivedHoldingVisible(archived, false)).toBe(false)
    expect(archivedHoldingVisible(archived, true)).toBe(true)
  })
})

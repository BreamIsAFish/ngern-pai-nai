import { describe, expect, it } from 'vitest'
import type { Account } from '../bridge/types'
import type { Leg } from '../ledger/model'
import type { Transaction } from '../transactions/model'
import { holdingValues, monthValueChange, pickHoldingForAccount, selectedBoundary, transactionLegs, visibleGroups } from './ledger'

const accounts: Account[] = [
  { accountId: 'kbank', name: 'KBank', baseCurrency: 'THB', inDefaultBoundary: true, order: 1, archived: false },
  { accountId: 'dime', name: 'Dime', baseCurrency: 'USD', inDefaultBoundary: false, order: 2, archived: false },
]
const legs: Leg[] = [
  { id: 'a', groupId: 'move', date: '2026-11-01', direction: 'REMOVE', accountId: 'kbank', holdingId: 'cash', qty: 3500, unitPrice: 1, priceCurrency: 'THB', category: null },
  { id: 'b', groupId: 'move', date: '2026-11-01', direction: 'ADD', accountId: 'dime', holdingId: 'usd', qty: 100, unitPrice: 35, priceCurrency: 'THB', category: null },
  { id: 'c', groupId: 'adjust', date: '2026-11-02', direction: 'ADD', accountId: 'kbank', holdingId: 'cash', qty: 10, unitPrice: 1, priceCurrency: 'THB', category: null },
]

describe('account ledger helpers', () => {
  it('keeps a holding for its account and otherwise picks cash, then an active holding', () => {
    const holdings = [
      { holdingId: 'cash', accountId: 'gold', symbol: 'THB', name: 'Cash', unit: '', priceCurrency: 'THB', assetClass: 'cash', archived: false },
      { holdingId: 'gold-bar', accountId: 'gold', symbol: 'GOLD', name: 'Gold', unit: 'baht-weight', priceCurrency: 'THB', assetClass: 'gold', archived: false },
      { holdingId: 'archived', accountId: 'stocks', symbol: 'OLD', name: 'Old', unit: 'share', priceCurrency: 'USD', assetClass: 'us_stock', archived: true },
      { holdingId: 'stock', accountId: 'stocks', symbol: 'NEW', name: 'New', unit: 'share', priceCurrency: 'USD', assetClass: 'us_stock', archived: false },
    ]
    expect(pickHoldingForAccount('gold', 'gold-bar', holdings)).toBe('gold-bar')
    expect(pickHoldingForAccount('gold', 'dime-cash-usd', holdings)).toBe('cash')
    expect(pickHoldingForAccount('stocks', 'dime-cash-usd', holdings)).toBe('stock')
    expect(pickHoldingForAccount('empty', 'dime-cash-usd', holdings)).toBe('')
  })
  it('normalizes legacy rows without account and holding IDs to the migration defaults', () => {
    const row = { id: 'legacy-lunch', date: '2026-12-02', type: 'expense', amount: 120, category: 'Food' } as Transaction
    expect(transactionLegs([row])).toEqual([expect.objectContaining({
      groupId: 'legacy-legacy-lunch', direction: 'REMOVE', accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: 120,
    })])
  })
  it('uses the default account boundary and classifies a move out', () => {
    const groups = visibleGroups(legs, selectedBoundary(null, accounts))
    expect(groups.map(group => group.kind)).toEqual(['adjustment', 'moved-out'])
  })
  it('values cash in its own currency and falls back to average cost when no quote exists', () => {
    const holdings = [
      { holdingId: 'thb', accountId: 'kbank', symbol: 'THB', name: 'Cash', unit: '', priceCurrency: 'THB', assetClass: 'cash', archived: false },
      { holdingId: 'usd', accountId: 'dime', symbol: 'USD', name: 'Cash', unit: '', priceCurrency: 'USD', assetClass: 'cash', archived: false },
      { holdingId: 'bond', accountId: 'dime', symbol: 'BOND', name: 'Bond', unit: 'unit', priceCurrency: 'THB', assetClass: 'th_bond', archived: false },
    ]
    const rows: Leg[] = [
      { ...legs[0], id: 'thb-add', groupId: 'thb-add', holdingId: 'thb', direction: 'ADD', qty: 50, unitPrice: 1 },
      { ...legs[1], id: 'usd-add', groupId: 'usd-add', holdingId: 'usd', direction: 'ADD', qty: 10, unitPrice: 35 },
      { ...legs[2], id: 'bond-add', groupId: 'bond-add', holdingId: 'bond', direction: 'ADD', qty: 2, unitPrice: 100 },
    ]
    const values = holdingValues(rows, holdings, [{ date: '2026-11-01', holdingId: 'fx-usdthb', price: 36, priceCurrency: 'THB', source: 'manual' }], '2026-11-02')
    expect(values.find(item => item.holding.holdingId === 'thb')).toMatchObject({ price: 1, value: 50, quote: undefined, unrealized: 0 })
    expect(values.find(item => item.holding.holdingId === 'usd')).toMatchObject({ value: 360, avgCost: 35, unrealized: 10 })
    expect(values.find(item => item.holding.holdingId === 'bond')).toMatchObject({ value: 200, price: 100 })
  })
  it('computes this month card change from dated values and hides it without prior history', () => {
    const cashHolding = { holdingId: 'thb', accountId: 'kbank', symbol: 'THB', name: 'Cash', unit: '', priceCurrency: 'THB', assetClass: 'cash', archived: false }
    const history: Leg[] = [
      { ...legs[0], id: 'prior', groupId: 'prior', holdingId: 'thb', date: '2026-10-01', direction: 'ADD', qty: 100, unitPrice: 1 },
      { ...legs[0], id: 'current', groupId: 'current', holdingId: 'thb', date: '2026-11-12', direction: 'ADD', qty: 25, unitPrice: 1 },
    ]
    expect(monthValueChange('kbank', '2026-11', [cashHolding], history, [], '2026-11-20')).toBe(25)
    expect(monthValueChange('dime', '2026-11', [cashHolding], history, [], '2026-11-20')).toBeNull()
  })
})

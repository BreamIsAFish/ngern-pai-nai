import { describe, expect, it } from 'vitest'
import type { Transaction } from '../transactions/model'
import { groupLegs, toLegs, type Pricing } from '../ledger/engine'
import { sampleHoldings } from '../ledger/sampleData'
import { breakdown, summaryEntries } from './summaryEntries'

const save = (items: Array<{ id: string; groupId?: string; direction: 'ADD' | 'REMOVE'; accountId?: string; holdingId?: string; qty: number; category?: string | null; tag?: string | null; destination?: string | null }>): Transaction[] => items.map(item => ({
  id: item.id, groupId: item.groupId ?? item.id, date: '2026-11-03', time: '05:00:00', type: item.direction === 'ADD' ? 'income' : 'expense', direction: item.direction,
  accountId: item.accountId ?? 'kbank', holdingId: item.holdingId ?? 'kbank-cash-thb', qty: item.qty, unitPrice: 1, priceCurrency: 'THB', category: item.category ?? null, tag: item.tag ?? null,
  amount: item.qty, note: '', destination: item.destination ?? null, transactionNumber: null, source: 'manual', dateInferred: false, createdAt: '', updatedAt: '',
}))

const pricing: Pricing = { legs: [], holdings: sampleHoldings, prices: [] }
const boundary = new Set(['kbank', 'truemoney', 'cash'])
const summarizeRows = (rows: Transaction[]) => {
  const legs = toLegs(rows)
  return summaryEntries(groupLegs(legs), boundary, { ...pricing, legs }, sampleHoldings, id => id)
}

describe('summary entries', () => {
  it('groups categories, Uncategorized, tags, No tag, costs, transfers, and excludes adjustments', () => {
    const totals = summarizeRows(save([
      { id: 'food-trip', direction: 'REMOVE', qty: 10, category: 'Food', tag: 'trip' },
      { id: 'food-untagged', direction: 'REMOVE', qty: 20, category: 'Food' },
      { id: 'loose', direction: 'REMOVE', qty: 30 },
      { id: 'multi-tag', direction: 'REMOVE', qty: 40, category: 'Transport', tag: 'food, trip' },
      { id: 'cost-main', groupId: 'cost-group', direction: 'REMOVE', qty: 50, category: 'Trade' },
      { id: 'cost-fee', groupId: 'cost-group', direction: 'REMOVE', qty: 2, category: 'Fees', destination: 'cost:Commission' },
      { id: 'transfer-out', groupId: 'move', direction: 'REMOVE', qty: 60 },
      { id: 'transfer-in', groupId: 'move', direction: 'ADD', accountId: 'truemoney', holdingId: 'truemoney-cash-thb', qty: 60 },
      { id: 'adjustment', direction: 'ADD', qty: 500, category: 'Adjustment' },
    ]))

    expect(totals.entries.map(({ kind, category, amount }) => [kind, category, amount])).toEqual([
      ['expense', 'Food', 10], ['expense', 'Food', 20], ['expense', 'Uncategorized', 30], ['expense', 'Transport', 40],
      ['expense', 'Fees', 2], ['expense', 'Trade', 50], ['transfer', 'Transfer', 60],
    ])
    expect(totals.adjustments).toBe(500)
    expect(totals.movedOut).toBe(0)
    expect(breakdown(totals.entries, 'category')).toEqual([
      { name: 'Transfer', amount: 60, count: 1 }, { name: 'Trade', amount: 50, count: 1 }, { name: 'Transport', amount: 40, count: 1 },
      { name: 'Food', amount: 30, count: 2 }, { name: 'Uncategorized', amount: 30, count: 1 }, { name: 'Fees', amount: 2, count: 1 },
    ])
    expect(breakdown(totals.entries, 'tag')).toEqual([
      { name: 'No tag', amount: 162, count: 5 }, { name: 'trip', amount: 30, count: 2 }, { name: 'food', amount: 20, count: 1 },
    ])
  })

  it('includes moved-out and moved-in entries in spending and income breakdowns', () => {
    const totals = summarizeRows(save([
      { id: 'moved-out', groupId: 'out', direction: 'REMOVE', accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: 75, tag: 'trip' },
      { id: 'outside-add', groupId: 'out', direction: 'ADD', accountId: 'outside', holdingId: 'outside-cash', qty: 75 },
      { id: 'moved-in', groupId: 'in', direction: 'ADD', accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: 40, category: 'Refund', tag: 'trip' },
      { id: 'outside-remove', groupId: 'in', direction: 'REMOVE', accountId: 'outside', holdingId: 'outside-cash', qty: 40 },
    ]))
    expect(totals.entries.map(({ kind, category, amount, moved }) => [kind, category, amount, moved])).toEqual([
      ['expense', 'Uncategorized', 75, true], ['income', 'Refund', 40, true],
    ])
    expect(totals.movedOut).toBe(75)
    expect(totals.movedIn).toBe(40)
    expect(totals.entries.filter(entry => entry.kind === 'expense').reduce((sum, entry) => sum + entry.amount, 0)).toBe(75)
    expect(totals.entries.filter(entry => entry.kind === 'income').reduce((sum, entry) => sum + entry.amount, 0)).toBe(40)
    expect(breakdown(totals.entries.filter(entry => entry.kind === 'expense'), 'category')).toEqual([
      { name: 'Uncategorized', amount: 75, count: 1 },
    ])
    expect(breakdown(totals.entries, 'tag')).toEqual([{ name: 'trip', amount: 115, count: 2 }])
  })
})

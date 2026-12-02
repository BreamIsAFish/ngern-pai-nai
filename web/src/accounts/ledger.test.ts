import { describe, expect, it } from 'vitest'
import type { Account } from '../bridge/types'
import type { Leg } from '../ledger/model'
import { selectedBoundary, visibleGroups } from './ledger'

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
  it('uses the default account boundary and classifies a move out', () => {
    const groups = visibleGroups(legs, selectedBoundary(null, accounts))
    expect(groups.map(group => group.kind)).toEqual(['adjustment', 'moved-out'])
  })
})

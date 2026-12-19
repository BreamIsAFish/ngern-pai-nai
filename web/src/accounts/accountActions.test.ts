import { describe, expect, it } from 'vitest'
import reorderAccountIds from './reorderAccountIds'
import { planAccountCurrencyUpdate } from './accountCurrencyUpdates'
import type { Account, Holding } from '../bridge/types'

const account = (accountId: string, order: number, archived = false): Account => ({ accountId, name: accountId, baseCurrency: 'THB', inDefaultBoundary: true, order, archived })

describe('reorderAccountIds', () => {
  it('swaps adjacent active accounts while leaving archived accounts in their sorted slot', () => {
    expect(reorderAccountIds([account('a', 1), account('old', 2, true), account('b', 3), account('c', 4)], 'b', -1)).toEqual(['b', 'old', 'a', 'c'])
  })

  it('keeps the list unchanged when the first or last account moves past an edge', () => {
    const accounts = [account('a', 1), account('b', 2)]
    expect(reorderAccountIds(accounts, 'a', -1)).toEqual(['a', 'b'])
    expect(reorderAccountIds(accounts, 'b', 1)).toEqual(['a', 'b'])
  })
})

describe('planAccountCurrencyUpdate', () => {
  it('updates holdings that followed the old account currency and leaves other currencies alone', () => {
    const holdings: Holding[] = [
      { holdingId: 'wise-cash-thb', accountId: 'wise', name: 'Cash', unit: '', priceCurrency: 'THB', archived: false, trackProfit: false },
      { holdingId: 'wise-fund', accountId: 'wise', name: 'Fund', unit: 'unit', priceCurrency: 'THB', archived: false, trackProfit: true },
      { holdingId: 'wise-usd-stock', accountId: 'wise', name: 'NVDA', unit: 'share', priceCurrency: 'USD', archived: false, trackProfit: true },
      { holdingId: 'other-cash-thb', accountId: 'other', name: 'Cash', unit: '', priceCurrency: 'THB', archived: false, trackProfit: false },
    ]

    expect(planAccountCurrencyUpdate('wise', holdings, 'THB', 'USD')).toEqual([
      { holdingId: 'wise-cash-thb', holding: { priceCurrency: 'USD', trackProfit: false } },
      { holdingId: 'wise-fund', holding: { priceCurrency: 'USD' } },
    ])
  })
})

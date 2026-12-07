import { describe, expect, it } from 'vitest'
import reorderAccountIds from './reorderAccountIds'
import type { Account } from '../bridge/types'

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

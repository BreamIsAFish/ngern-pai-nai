import { describe, expect, it } from 'vitest'
import type { Transaction } from '../transactions/model'
import { summarizeBoundary } from './boundarySummary'

const leg = (id: string, direction: 'ADD' | 'REMOVE', accountId: string, category: string | null = null): Transaction => ({
  id, groupId: 'topup', date: '2026-11-03', time: '12:00:00', type: direction === 'ADD' ? 'income' : 'expense', direction,
  accountId, holdingId: `${accountId}-cash`, qty: direction === 'ADD' ? 100 : 3500, unitPrice: 1, priceCurrency: 'THB',
  category, tag: null, amount: direction === 'ADD' ? 100 : 3500, note: '', destination: null, transactionNumber: null,
  source: 'manual', dateInferred: false, createdAt: '', updatedAt: '',
})

describe('summarizeBoundary', () => {
  it('keeps legacy income and expense rows inside the default KBank boundary', () => {
    const legacy = (id: string, type: 'income' | 'expense', category: string, amount: number): Transaction => ({
      id, date: '2026-11-03', time: '12:00:00', type, category, tag: null, amount, note: '', destination: null,
      transactionNumber: null, source: 'manual', dateInferred: false, createdAt: '', updatedAt: '',
    })
    expect(summarizeBoundary([legacy('expense', 'expense', 'Food', 120), legacy('income', 'income', 'Salary', 45000)], new Set(['kbank']))).toMatchObject({
      expense: { Food: 120 }, income: { Salary: 45000 },
    })
  })

  it('classifies a KBank to Dime top-up as moved out, then as a transfer when Dime joins', () => {
    const rows = [leg('remove', 'REMOVE', 'kbank'), leg('add', 'ADD', 'dime')]
    expect(summarizeBoundary(rows, new Set(['kbank', 'truemoney', 'cash']))).toMatchObject({ movedOut: 3500, transfers: 0 })
    expect(summarizeBoundary(rows, new Set(['kbank', 'truemoney', 'cash', 'dime']))).toMatchObject({ movedOut: 0, transfers: 3500 })
  })
})

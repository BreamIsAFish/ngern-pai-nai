import { classifyGroup } from '../ledger/derived'
import type { Transaction } from '../transactions/model'
import { uncategorizedLabel } from './filterBreakdownEntries'

export interface BoundarySummary {
  expense: Record<string, number>
  income: Record<string, number>
  transfers: number
  movedOut: number
  movedIn: number
  adjustments: number
}

export function summarizeBoundary(transactions: Transaction[], boundary: Set<string>, usdToThb = 1): BoundarySummary {
  const groups = new Map<string, Transaction[]>()
  for (const transaction of transactions) {
    const groupId = transaction.groupId ?? transaction.id
    groups.set(groupId, [...(groups.get(groupId) ?? []), transaction])
  }
  const summary: BoundarySummary = { expense: {}, income: {}, transfers: 0, movedOut: 0, movedIn: 0, adjustments: 0 }
  for (const groupRows of groups.values()) {
    const feeRows = groupRows.filter(row => /^(fee|tax)s?$/i.test(row.category ?? '') && (row.direction ?? (row.type === 'income' ? 'ADD' : 'REMOVE')) === 'REMOVE')
    for (const row of feeRows) {
      if (!boundary.has(row.accountId ?? 'kbank')) continue
      const category = row.category ?? 'Fees'
      const amount = (row.qty ?? row.amount) * (row.unitPrice ?? 1) * (row.priceCurrency?.toUpperCase() === 'USD' ? usdToThb : 1)
      summary.expense[category] = (summary.expense[category] ?? 0) + amount
    }
    const rows = groupRows.filter(row => !feeRows.includes(row))
    if (!rows.length) continue
    const legs = rows.map(row => ({
      id: row.id,
      groupId: row.groupId ?? row.id,
      date: row.date,
      direction: row.direction ?? (row.type === 'income' ? 'ADD' as const : 'REMOVE' as const),
      accountId: row.accountId ?? 'kbank',
      holdingId: row.holdingId ?? '',
      qty: row.qty ?? row.amount,
      unitPrice: row.unitPrice ?? 1,
      priceCurrency: row.priceCurrency ?? 'THB',
      category: row.category,
    }))
    const legacyTransfer = rows.length === 1 && rows[0].type === 'transfer'
    const uncategorizedReceipt = rows.length === 1 && rows[0].source === 'receipt_ai' && rows[0].type === 'expense' && !rows[0].category
    const kind = legacyTransfer ? 'transfer' : uncategorizedReceipt ? 'expense' : classifyGroup(legs, boundary)
    const amount = (direction: 'ADD' | 'REMOVE') => {
      const source = rows.filter(row => (row.direction ?? (row.type === 'income' ? 'ADD' : 'REMOVE')) === direction)
      return source.reduce((sum, row) => sum + (row.qty ?? row.amount) * (row.unitPrice ?? 1) * (row.priceCurrency?.toUpperCase() === 'USD' ? usdToThb : 1), 0)
    }
    if (kind === 'expense') {
      const category = rows.find(row => (row.direction ?? (row.type === 'income' ? 'ADD' : 'REMOVE')) === 'REMOVE' && row.category)?.category ?? uncategorizedLabel
      summary.expense[category] = (summary.expense[category] ?? 0) + amount('REMOVE')
    } else if (kind === 'income') {
      const category = rows.find(row => (row.direction ?? (row.type === 'income' ? 'ADD' : 'REMOVE')) === 'ADD' && row.category)?.category ?? uncategorizedLabel
      summary.income[category] = (summary.income[category] ?? 0) + amount('ADD')
    } else if (kind === 'transfer') summary.transfers += amount('REMOVE')
    else if (kind === 'moved-out') summary.movedOut += amount('REMOVE')
    else if (kind === 'moved-in') summary.movedIn += amount('ADD')
    else if (kind === 'adjustment' && rows.some(row => row.accountId && boundary.has(row.accountId))) summary.adjustments += amount(rows[0].direction ?? 'ADD')
  }
  return summary
}

import { describe, expect, it } from 'vitest'
import type { Account, Holding, Price } from '../bridge/types'
import type { Transaction } from '../transactions/model'
import { cardFigures, classify, describeGroup, groupLegs, positions, profit, quoteAt, quantitiesAt, fxRate, summarize, toLegs, valueAt, valueSeries, type Pricing } from './engine'
import { sampleGroups, sampleHoldings, samplePrices, type LegInput } from './sampleData'

/** Saves groups the way the native gateway does: type per direction, amount = qty × unitPrice. */
function save(groups: LegInput[][]): Transaction[] {
  return groups.flatMap((legs, groupIndex) => legs.map((leg, index) => ({
    ...leg,
    id: `r${groupIndex}-${index}`,
    groupId: `g${groupIndex}`,
    type: leg.direction === 'ADD' ? 'income' as const : 'expense' as const,
    amount: leg.qty * leg.unitPrice,
    transactionNumber: null,
    dateInferred: false,
    createdAt: '',
    updatedAt: '',
  })))
}

const boundary = new Set(['kbank', 'truemoney', 'cash'])
const pricing = (groups: LegInput[][] = sampleGroups, prices: Price[] = samplePrices, holdings: Holding[] = sampleHoldings): Pricing => ({ legs: toLegs(save(groups)), prices, holdings })
const near = (value: number, expected: number) => expect(value).toBeCloseTo(expected, 2)

describe('sample data', () => {
  const p = pricing()
  it('gives the expected balances', () => {
    near(valueAt('kbank', '2026-11-30', p), 37190)
    near(valueAt('truemoney', '2026-11-30', p), 1535)
    near(valueAt('cash', '2026-11-30', p), 910)
  })
  it('never overdraws Dime USD cash', () => {
    const legs = p.legs.filter(leg => leg.holdingId === 'dime-cash-usd').sort((a, b) => a.date.localeCompare(b.date) || (a.direction === 'ADD' ? -1 : 1))
    let balance = 0
    for (const leg of legs) { balance += leg.direction === 'ADD' ? leg.qty : -leg.qty; expect(balance).toBeGreaterThanOrEqual(0) }
  })
  it('counts November spending by category and keeps the opening balance out of income', () => {
    const november = groupLegs(p.legs.filter(leg => leg.date.startsWith('2026-11')))
    const summary = summarize(november, boundary, p)
    expect(summary.expense).toEqual({ Food: 375, Transport: 185 })
    expect(summary.income).toEqual({ Salary: 45000 })
    expect(summary.expenseGroups).toEqual({ Food: 3, Transport: 1 })
    expect(summary.transferCount).toBe(2)
    near(summary.movedOut, 3500 + 2505)
  })
  it('includes commission in NVDA purchase basis', () => {
    const nvda = positions('dime', '2026-11-30', p).find(item => item.holding.holdingId === 'dime-nvda')!
    near(nvda.avgCostThb, 7010.5)
  })
})

describe('USD/THB rates', () => {
  const crossMove = (date: string, time: string, thb: number, shares: number, price: number): LegInput[] => [
    { ...sampleGroups[3][0], date, time, direction: 'REMOVE', accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: thb, unitPrice: 1, priceCurrency: 'THB' },
    { ...sampleGroups[10][1], date, time, direction: 'ADD', accountId: 'dime', holdingId: 'dime-nvda', qty: shares, unitPrice: price, priceCurrency: 'USD' },
  ]
  it('derives the rate from any cross-currency move, including a holding purchase', () => {
    const moved = pricing([crossMove('2026-12-05', '10:00:00', 3420, 2, 50)], [])
    expect(fxRate('2026-12-05', moved)).toBe(34.2)
    const edited = pricing([crossMove('2026-12-05', '10:00:00', 3000, 2, 50)], [])
    expect(fxRate('2026-12-05', edited)).toBe(30)
    expect(fxRate('2026-12-05', pricing([], []))).toBeUndefined()
  })
  it('prefers a typed rate on the same day, then a later move on a later day', () => {
    const sameDayTyped = pricing([crossMove('2026-12-05', '10:00:00', 3420, 2, 50)], [
      { date: '2026-12-05', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB', source: 'manual' },
    ])
    expect(fxRate('2026-12-05', sameDayTyped)).toBe(35)
    const olderTyped = pricing([crossMove('2026-12-06', '10:00:00', 3420, 2, 50)], [
      { date: '2026-12-05', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB', source: 'manual' },
    ])
    expect(fxRate('2026-12-06', olderTyped)).toBe(34.2)
  })
})

describe('prices and cards', () => {
  const p = pricing()
  it('never uses a later price for an earlier date', () => {
    expect(quoteAt('dime-nvda', '2026-11-30', p)?.price).toBe(200.3)
    expect(quoteAt('dime-nvda', '2026-12-02', p)?.price).toBe(236)
  })
  it('shows the end-of-month value and the change during a past month', () => {
    const figures = cardFigures('kbank', '2026-11', '2026-12-06', p)
    near(figures.value, 37190)
    near(figures.change, 37190)
    near(cardFigures('kbank', '2026-12', '2026-12-06', p).change, 0)
  })
  it('counts negative balances', () => {
    const overdrawn = pricing([[{ ...sampleGroups[3][0], qty: 500 }]])
    near(valueAt('kbank', '2026-11-30', overdrawn), -500)
    near(valueAt('all', '2026-11-30', overdrawn), -500)
  })
  it('excludes archived accounts from All while keeping per-account totals', () => {
    const archivedAccount: Account = { accountId: 'contra', name: 'Contra', baseCurrency: 'THB', inDefaultBoundary: true, order: 2, archived: true }
    const archivedHolding: Holding = { holdingId: 'contra-cash', accountId: 'contra', name: 'Cash', unit: '', priceCurrency: 'THB', archived: true, trackProfit: false }
    const leg = { ...sampleGroups[3][0], accountId: 'contra', holdingId: 'contra-cash', qty: 500 }
    const withContra = { ...pricing([[leg]]), accounts: [archivedAccount], holdings: [archivedHolding] }
    near(valueAt('contra', '2026-11-30', withContra), -500)
    near(valueAt('all', '2026-11-30', withContra), 0)
    expect(cardFigures('all', '2026-11', '2026-12-06', withContra).value).toBe(0)
  })
  it('keeps v5 cost rows as ordinary REMOVE legs after their label is dropped', () => {
    const oldCost = { id: 'old-cost', date: '2026-12-05', time: '10:00:00', type: 'expense' as const, amount: 5, category: 'Fees', costLabel: 'Commission' } as unknown as Transaction
    const [leg] = toLegs([oldCost])
    expect(leg).toMatchObject({ direction: 'REMOVE', qty: 5, category: 'Fees' })
    expect(quantitiesAt('2026-12-05', [leg])['kbank-cash-thb']).toBe(-5)
    expect(classify(groupLegs([leg])[0], new Set(['kbank']), { ...p, legs: [leg] })).toMatchObject({ kind: 'expense', amount: 5, category: 'Fees' })
  })
  it('caps the current month at today and handles a month with no earlier history', () => {
    const thb = sampleHoldings[0]
    const rows = [
      { ...sampleGroups[3][0], direction: 'ADD' as const, date: '2026-11-20', qty: 100 },
      { ...sampleGroups[3][0], direction: 'ADD' as const, date: '2026-12-20', qty: 25 },
    ]
    const current = pricing([rows], [], [thb])
    expect(cardFigures('kbank', '2026-12', '2026-12-10', current)).toEqual({ value: 100, change: 0 })
    const noHistory = pricing([], [], [thb])
    expect(cardFigures('kbank', '2026-12', '2026-12-10', noHistory)).toEqual({ value: 0, change: 0 })
  })
})

describe('classification', () => {
  const p = pricing()
  const group = (legs: LegInput[]) => groupLegs(toLegs(save([legs])))[0]
  const base = sampleGroups[3][0]
  it('counts a Remove with no category as Uncategorized spending', () => {
    const result = classify(group([{ ...base, category: null }]), boundary, p)
    expect(result).toMatchObject({ kind: 'expense', category: 'Uncategorized', amount: 120 })
  })
  it('never counts an Adjustment', () => {
    expect(classify(group([{ ...base, direction: 'ADD', category: 'Adjustment' }]), boundary, p).kind).toBe('adjustment')
  })
  it('classifies income, transfers, boundary moves, and same-account trades', () => {
    expect(classify(group([{ ...base, direction: 'ADD', category: 'Salary' }]), boundary, p).kind).toBe('income')
    const move = [
      { ...base, qty: 3500, category: null },
      { ...base, direction: 'ADD' as const, accountId: 'dime', holdingId: 'dime-cash-usd', qty: 100, unitPrice: 35, category: null },
    ]
    expect(classify(group(move), boundary, p)).toMatchObject({ kind: 'moved-out', amount: 3500 })
    expect(classify(group(move), new Set([...boundary, 'dime']), p)).toMatchObject({ kind: 'transfer', amount: 3500 })
    expect(classify(group(move), new Set(['dime']), p)).toMatchObject({ kind: 'moved-in', amount: 3500 })
    expect(classify(group([
      { ...base, accountId: 'dime', holdingId: 'dime-cash-usd', qty: 10, unitPrice: 1, priceCurrency: 'USD' },
      { ...base, direction: 'ADD', accountId: 'dime', holdingId: 'dime-nvda', qty: 0.1, unitPrice: 100, priceCurrency: 'USD' },
    ]), new Set(['dime']), p).kind).toBe('trade')
  })
  it('maps legacy rows without IDs into the default KBank boundary', () => {
    const legacy = { id: 'legacy', date: '2026-11-02', time: '05:00:00', type: 'expense', amount: 75, category: 'Food' } as Transaction
    const legs = toLegs([legacy])
    expect(legs[0]).toMatchObject({ accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: 75 })
    expect(classify(groupLegs(legs)[0], boundary, { ...p, legs })).toMatchObject({ kind: 'expense', amount: 75 })
  })
  it('describes a buy and a transfer', () => {
    const accountName = (id: string) => ({ kbank: 'KBank', truemoney: 'TrueMoney' } as Record<string, string>)[id] ?? id
    const groups = groupLegs(p.legs)
    expect(describeGroup(groups.find(item => item.legs.some(leg => leg.holdingId === 'dime-nvda'))!, { holdings: sampleHoldings, accountName })).toBe('Buy NVDA 0.5')
    expect(describeGroup(groups.find(item => item.legs.some(leg => leg.holdingId === 'dime-nvda'))!, { holdings: sampleHoldings.map(holding => holding.holdingId === 'dime-nvda' ? { ...holding, name: 'NVIDIA' } : holding), accountName })).toBe('Buy NVIDIA 0.5')
    expect(describeGroup(groups.find(item => item.legs.some(leg => leg.holdingId === 'truemoney-cash-thb' && leg.direction === 'ADD' && !leg.category))!, { holdings: sampleHoldings, accountName })).toBe('KBank → TrueMoney')
  })
})

describe('profit', () => {
  it('follows the scope and reports dividends (net of tax)', () => {
    const p = pricing()
    const dime = profit('dime', '2026-12-01', '2026-12-06', p)
    near(dime.dividends, 1.7 * 34.2)
    expect(profit('kbank', '2026-11-01', '2026-12-06', p).totalReturn).toBe(0)
    const gold = profit('gold', '2026-11-01', '2026-12-06', p)
    near(gold.unrealized, 0.04 * 64000 - 2505)
    const all = profit('all', '2026-12-01', '2026-12-06', p)
    near(all.unrealizedChange, dime.unrealizedChange + 55)
    near(all.totalReturn, dime.totalReturn + 55)
  })
  it('realizes a sale against the average cost', () => {
    const sell: LegInput[] = [
      { ...sampleGroups[10][1], date: '2026-12-02', direction: 'REMOVE', qty: 0.25, unitPrice: 240 },
      { ...sampleGroups[10][0], date: '2026-12-02', direction: 'ADD', qty: 60, unitPrice: 1, priceCurrency: 'USD' },
    ]
    const p = pricing([...sampleGroups, sell])
    // Tax and sale legs both reduce their holdings at the current average cost.
    near(profit('dime', '2026-12-01', '2026-12-06', p).realized, 299.375)
    const nvda = positions('dime', '2026-12-02', p).find(item => item.holding.holdingId === 'dime-nvda')!
    near(nvda.qty, 0.25)
    near(nvda.costThb, 1752.625)
  })
  it('uses the historical USD cash average for a stock purchase and updates it on a later top-up', () => {
    const topup = (date: string, qty: number, rate: number): LegInput[] => [{
      ...sampleGroups[9][1], date, direction: 'ADD', accountId: 'dime', holdingId: 'dime-cash-usd', qty, unitPrice: rate, priceCurrency: 'THB', category: 'Adjustment',
    }]
    const purchase: LegInput[] = [
      { ...sampleGroups[10][0], date: '2026-11-02', direction: 'REMOVE', qty: 50, unitPrice: 1, priceCurrency: 'USD' },
      { ...sampleGroups[10][1], date: '2026-11-02', qty: 0.25, unitPrice: 200, priceCurrency: 'USD' },
    ]
    const p = pricing([topup('2026-11-01', 100, 35), purchase, topup('2026-11-03', 100, 40)], [
      { date: '2026-11-01', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB', source: 'manual' },
      { date: '2026-11-02', holdingId: 'fx-usdthb', price: 40, priceCurrency: 'THB', source: 'manual' },
    ])
    near(positions('dime', '2026-11-02', p).find(item => item.holding.holdingId === 'dime-nvda')!.costThb, 1750)
    near(positions('dime', '2026-11-03', p).find(item => item.holding.holdingId === 'dime-cash-usd')!.avgCostThb, (1750 + 4000) / 150)
  })
  it('draws a value series only with two or more points', () => {
    const p = pricing()
    expect(valueSeries('dime', '2026-11-01', '2026-12-06', p).length).toBeGreaterThan(1)
    expect(valueSeries('kbank', '2026-11-01', '2026-12-06', p)).toEqual([])
  })
})

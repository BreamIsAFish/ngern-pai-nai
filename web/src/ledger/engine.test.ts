import { describe, expect, it } from 'vitest'
import type { Holding, Price } from '../bridge/types'
import type { Transaction } from '../transactions/model'
import { cardFigures, classify, describeGroup, groupLegs, positions, profit, quoteAt, quantitiesAt, summarize, toLegs, valueAt, valueSeries, type Pricing } from './engine'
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
  it('keeps realized profit and costs consistent for a fee', () => {
    const result = profit('dime', '2026-11-01', '2026-11-30', p)
    near(result.realized, 0)
    near(result.costs, 0.15 * 35)
  })
  it('averages NVDA at ฿7,000 a share', () => {
    const nvda = positions('dime', '2026-11-30', p).find(item => item.holding.holdingId === 'dime-nvda')!
    near(nvda.avgCostThb, 7000)
  })
})

describe('prices and cards', () => {
  const p = pricing()
  it('never uses a later price for an earlier date', () => {
    expect(quoteAt('dime-nvda', '2026-11-30', p)?.price).toBe(200)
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
  it('counts fee rows as ordinary holding removals and spending', () => {
    const purchase: LegInput[] = [
      { ...sampleGroups[10][0], date: '2026-12-05', qty: 450, unitPrice: 1 },
      { ...sampleGroups[10][1], date: '2026-12-05', qty: 2.5, unitPrice: 180 },
      { ...sampleGroups[10][2], date: '2026-12-05', qty: 0.5, unitPrice: 1 },
    ]
    const withoutCost: LegInput[] = purchase.slice(0, 2)
    const withCost = pricing([purchase], [{ date: '2026-12-01', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB', source: 'manual' }])
    const noCost = pricing([withoutCost], [{ date: '2026-12-01', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB', source: 'manual' }])
    expect(quantitiesAt('2026-12-05', withCost.legs)).toMatchObject({ 'dime-cash-usd': -450.5, 'dime-nvda': 2.5 })
    expect(positions('dime', '2026-12-05', withCost).find(item => item.holding.holdingId === 'dime-nvda')?.qty).toBe(2.5)
    near(valueAt('dime', '2026-12-05', withCost), valueAt('dime', '2026-12-05', noCost) - 0.5 * 35)
    near(positions('dime', '2026-12-05', withCost).find(item => item.holding.holdingId === 'dime-nvda')!.costThb,
      positions('dime', '2026-12-05', noCost).find(item => item.holding.holdingId === 'dime-nvda')!.costThb)
    const result = classify(groupLegs(withCost.legs).find(group => group.date === '2026-12-05')!, new Set(['dime']), withCost)
    near(result.costs[0].amount, 17.5)
    near(summarize([groupLegs(withCost.legs).find(group => group.date === '2026-12-05')!], new Set(['dime']), withCost).expense.Fees, 17.5)
  })
  it('keeps inferred legacy fee legs in balance calculations', () => {
    const legacy: LegInput[] = [
      { ...sampleGroups[3][0], date: '2026-12-05', qty: 10 },
      { ...sampleGroups[3][0], date: '2026-12-05', qty: 2, category: 'Fees', destination: null },
    ]
    const p = pricing([legacy], [], [sampleHoldings[0]])
    expect(quantitiesAt('2026-12-05', p.legs)['kbank-cash-thb']).toBe(-12)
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
  it('counts additional costs as spending inside the boundary', () => {
    const result = classify(group([
      { ...base, category: null },
      { ...base, accountId: 'truemoney', holdingId: 'truemoney-cash-thb', direction: 'ADD', category: null },
      { ...base, qty: 10, category: 'Fees', destination: 'cost:Transfer fee' },
    ]), boundary, p)
    expect(result.kind).toBe('transfer')
    expect(result.costs).toEqual([{ category: 'Fees', amount: 10, label: 'Transfer fee' }])
  })
  it('counts a fee as a cash removal and keeps it separate from the purchase category', () => {
    const lunch: LegInput[] = [
      { ...base, direction: 'REMOVE', holdingId: 'kbank-cash-thb', qty: 100, unitPrice: 1, category: 'Food' },
      { ...base, direction: 'REMOVE', holdingId: 'kbank-cash-thb', qty: 5, unitPrice: 1, category: 'Fees', destination: 'cost:Card fee' },
    ]
    const p = pricing([lunch], [], [sampleHoldings[0]])
    expect(quantitiesAt('2026-11-03', p.legs)['kbank-cash-thb']).toBe(-105)
    const result = classify(group(lunch), new Set(['kbank']), p)
    expect(result).toMatchObject({ kind: 'expense', amount: 100, category: 'Food', costs: [{ amount: 5, category: 'Fees' }] })
    expect(summarize([group(lunch)], new Set(['kbank']), p).expense).toEqual({ Fees: 5, Food: 100 })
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
  it('follows the scope and reports dividends and tax', () => {
    const p = pricing()
    const dime = profit('dime', '2026-12-01', '2026-12-06', p)
    near(dime.dividends, 2 * 34.2)
    near(dime.costs, 0.3 * 34.2)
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
    near(profit('dime', '2026-12-01', '2026-12-06', p).realized, 301.76086666)
    const nvda = positions('dime', '2026-12-02', p).find(item => item.holding.holdingId === 'dime-nvda')!
    near(nvda.qty, 0.25)
    near(nvda.costThb, 1750)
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

import { describe, expect, it } from 'vitest'
import { averageCost, balances, classifyGroup, latestPrice, realizedProfit, toTHB, totalReturn, transferLabel, unrealized } from './derived'
import type { Leg, PricePoint } from './model'

const leg = (id: string, direction: Leg['direction'], accountId: string, holdingId: string, qty: number, category: string | null = null): Leg => ({ id, groupId: id, date: '2026-11-01', direction, accountId, holdingId, qty, unitPrice: 1, priceCurrency: 'THB', category })
const prices: PricePoint[] = [{ date: '2026-11-01', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB' }, { date: '2026-11-01', holdingId: 'nvda', price: 236, priceCurrency: 'USD' }]

describe('ledger derived logic', () => {
  it('classifies expenses, transfers, boundary moves, and adjustments', () => {
    expect(classifyGroup([leg('a','REMOVE','kbank','cash',1,'Food')], new Set(['kbank']))).toBe('expense')
    expect(classifyGroup([leg('a','REMOVE','kbank','cash',1),leg('b','ADD','cash','cash',1)], new Set(['kbank','cash']))).toBe('transfer')
    expect(classifyGroup([leg('a','REMOVE','kbank','cash',1),leg('b','ADD','dime','usd',1)], new Set(['kbank']))).toBe('moved-out')
    expect(classifyGroup([leg('a','ADD','kbank','cash',1)], new Set(['kbank']))).toBe('adjustment')
  })
  it('calculates balances, dated prices, conversion, and cash buy/sell labels', () => {
    const rows = [leg('a','ADD','dime','usd',4), leg('b','REMOVE','dime','usd',1)]
    expect(balances(rows).usd).toBe(3)
    expect(latestPrice('nvda','2026-11-05',prices)?.price).toBe(236)
    expect(toTHB(10,'USD','2026-11-05',prices)).toBe(350)
    expect(transferLabel('cash','us_stock')).toBe('Buy')
    expect(transferLabel('gold','cash')).toBe('Sell')
  })
  it('uses the latest dated trade leg as a holding price point', () => {
    const buy = { ...leg('buy', 'ADD', 'gold', 'gold-bar', .04), date: '2026-11-06', unitPrice: 62625 }
    expect(latestPrice('gold-bar', '2026-11-06', [], [buy])).toMatchObject({ price: 62625, date: '2026-11-06' })
  })
  it('keeps dividend cash priced at USD/THB when a group also has tax', () => {
    const rows: Leg[] = [
      { ...leg('topup', 'ADD', 'dime', 'dime-cash-usd', 100), groupId: 'topup', unitPrice: 35, priceCurrency: 'THB' },
      { ...leg('dividend', 'ADD', 'dime', 'dime-cash-usd', 2), groupId: 'dividend', unitPrice: 1, priceCurrency: 'USD' },
      { ...leg('tax', 'REMOVE', 'dime', 'dime-cash-usd', .3), groupId: 'dividend', unitPrice: 1, priceCurrency: 'USD' },
    ]
    expect(averageCost(rows, 'dime-cash-usd', prices)).toBe(35)
  })
  it('computes average cost and realized and unrealized returns', () => {
    const rows: Leg[] = [{ ...leg('buy','ADD','dime','nvda',1), unitPrice: 200, priceCurrency: 'USD' }, { ...leg('div','ADD','dime','usd-cash',2,'Dividend'), unitPrice: 2, priceCurrency: 'USD' }]
    expect(averageCost(rows,'nvda',prices)).toBe(7000)
    expect(realizedProfit(rows,'2026-11-01','2026-11-30',prices)).toBe(140)
    expect(unrealized(rows,'2026-11-05',prices)).toBe(1260)
    expect(totalReturn(100,60,10)).toBe(30)
  })
  it('uses the historical USD cash average when assigning stock cost basis', () => {
    const rows: Leg[] = [
      { ...leg('topup','ADD','dime','dime-cash-usd',100), groupId:'topup', unitPrice:35, priceCurrency:'THB', date:'2026-10-01' },
      { ...leg('cash-out','REMOVE','dime','dime-cash-usd',100), groupId:'buy', unitPrice:1, priceCurrency:'USD', date:'2026-10-02' },
      { ...leg('stock-in','ADD','dime','dime-nvda',.5), groupId:'buy', unitPrice:200, priceCurrency:'USD', date:'2026-10-02' },
    ]
    const historicPrices = [...prices, { date: '2026-10-01', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB' }]
    expect(averageCost(rows, 'dime-cash-usd', historicPrices)).toBe(0)
    expect(averageCost(rows, 'dime-nvda', historicPrices)).toBe(7000)
  })
})

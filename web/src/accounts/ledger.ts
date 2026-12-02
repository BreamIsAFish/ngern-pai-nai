import type { Account, Holding, Price } from '../bridge/types'
import type { Transaction } from '../transactions/model'
import { balances, classifyGroup, averageCost, latestPrice, toTHB } from '../ledger/derived'
import type { Leg } from '../ledger/model'

export function transactionLegs(rows: Transaction[]): Leg[] {
  return rows.filter(row => row.groupId || row.type === 'income' || row.type === 'expense' || row.type === 'transfer').map(row => ({
    id: row.id, groupId: row.groupId ?? `legacy-${row.id}`, date: row.date,
    direction: row.direction ?? (row.type === 'income' ? 'ADD' : 'REMOVE'), accountId: row.accountId ?? 'kbank',
    holdingId: row.holdingId ?? 'kbank-cash-thb', qty: row.qty ?? row.amount, unitPrice: row.unitPrice ?? 1,
    priceCurrency: row.priceCurrency ?? 'THB', category: row.category,
  }))
}

export function pickHoldingForAccount(accountId: string, currentHoldingId: string, holdings: Holding[]): string {
  if (holdings.some(holding => holding.holdingId === currentHoldingId && holding.accountId === accountId)) return currentHoldingId
  return holdings.find(holding => holding.accountId === accountId && holding.assetClass === 'cash')?.holdingId
    ?? holdings.find(holding => holding.accountId === accountId && !holding.archived)?.holdingId
    ?? ''
}

export function selectedBoundary(accountId: string | null, accounts: Account[]): Set<string> {
  return new Set(accounts.filter(account => !account.archived && (accountId === null ? account.inDefaultBoundary : account.accountId === accountId)).map(account => account.accountId))
}

export function visibleGroups(legs: Leg[], boundary: Set<string>) {
  const groups = new Map<string, Leg[]>()
  for (const leg of legs) groups.set(leg.groupId, [...(groups.get(leg.groupId) ?? []), leg])
  return [...groups.entries()].map(([groupId, group]) => ({ groupId, legs: group, kind: group.length === 1 && /^transfer$/i.test(group[0].category ?? '') ? 'transfer' as const : classifyGroup(group, boundary) }))
    .filter(group => group.kind !== 'hidden').sort((a, b) => b.legs[0].date.localeCompare(a.legs[0].date))
}

export function holdingValues(legs: Leg[], holdings: Holding[], prices: Price[], date: string) {
  const usablePrices = prices.some(price => price.holdingId === 'fx-usdthb' && price.date <= date)
    ? prices : [...prices, { date: '1900-01-01', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB' }]
  const qtyByHolding = balances(legs)
  return holdings.filter(holding => !holding.archived).map(holding => {
    const qty = qtyByHolding[holding.holdingId] ?? 0
    const cashHolding = holding.assetClass === 'cash'
    const cashThb = cashHolding && holding.priceCurrency.toUpperCase() === 'THB'
    const quote = cashThb ? undefined : latestPrice(holding.holdingId, date, usablePrices, legs)
    const avgCost = averageCost(legs, holding.holdingId, usablePrices)
    const price = cashThb ? 1 : quote?.price ?? (cashHolding ? 1 : avgCost)
    const value = cashThb ? qty : cashHolding && holding.priceCurrency.toUpperCase() === 'USD' ? toTHB(qty, 'USD', date, usablePrices)
      : quote ? toTHB(qty * price, quote.priceCurrency, date, usablePrices)
        : qty * avgCost
    const unrealized = value - qty * avgCost
    return { holding, qty, quote, price, value, avgCost, unrealized, percent: qty * avgCost ? unrealized / (qty * avgCost) * 100 : 0 }
  }).filter(item => item.qty > 0)
}

export function monthValueChange(accountId: string, month: string, holdings: Holding[], legs: Leg[], prices: Price[], today: string) {
  const [year, monthNumber] = month.split('-').map(Number)
  const monthStart = `${month}-01`
  const priorEndDate = new Date(Date.UTC(year, monthNumber - 1, 0)).toISOString().slice(0, 10)
  const scopedHoldings = accountId === 'all' ? holdings : holdings.filter(holding => holding.accountId === accountId)
  const scopedIds = new Set(scopedHoldings.map(holding => holding.holdingId))
  const scopedLegs = legs.filter(leg => scopedIds.has(leg.holdingId))
  if (!scopedLegs.some(leg => leg.date < monthStart)) return null
  const priorLegs = scopedLegs.filter(leg => leg.date <= priorEndDate)
  const currentLegs = scopedLegs.filter(leg => leg.date <= today)
  const total = (rows: Leg[], asOf: string) => holdingValues(rows, scopedHoldings, prices, asOf).reduce((sum, item) => sum + item.value, 0)
  return total(currentLegs, today) - total(priorLegs, priorEndDate)
}

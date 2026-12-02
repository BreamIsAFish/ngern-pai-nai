import type { Account, Holding, Price } from '../bridge/types'
import type { Transaction } from '../transactions/model'
import { balances, classifyGroup, averageCost, latestPrice, toTHB } from '../ledger/derived'
import type { Leg } from '../ledger/model'

export function transactionLegs(rows: Transaction[]): Leg[] {
  return rows.filter(row => row.groupId && row.direction && row.holdingId && row.qty != null).map(row => ({
    id: row.id, groupId: row.groupId!, date: row.date, direction: row.direction!, accountId: row.accountId ?? null,
    holdingId: row.holdingId!, qty: row.qty!, unitPrice: row.unitPrice ?? 1, priceCurrency: row.priceCurrency ?? 'THB', category: row.category,
  }))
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
    const quote = latestPrice(holding.holdingId, date, usablePrices)
    const price = quote?.price ?? (holding.assetClass === 'cash' ? 1 : 0)
    const value = quote ? toTHB(qty * price, quote.priceCurrency, date, usablePrices)
      : holding.priceCurrency === 'THB' ? qty * price
        : holding.assetClass === 'cash' ? toTHB(qty * price, holding.priceCurrency, date, usablePrices) : 0
    const avgCost = averageCost(legs, holding.holdingId, usablePrices)
    const unrealized = value - qty * avgCost
    return { holding, qty, quote, price, value, avgCost, unrealized, percent: qty * avgCost ? unrealized / (qty * avgCost) * 100 : 0 }
  }).filter(item => item.qty > 0)
}

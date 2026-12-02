import type { GroupClass, Leg, PricePoint } from './model'

export function classifyGroup(legs: Leg[], boundary: Set<string>): GroupClass {
  if (!legs.length) return 'hidden'
  if (legs.length === 1 && !legs[0].category) return 'adjustment'
  const inside = legs.filter(leg => leg.accountId != null && boundary.has(leg.accountId))
  const outside = legs.length - inside.length
  if (!inside.length) return 'hidden'
  const fees = legs.filter(leg => /^(fee|tax)s?$/i.test(leg.category ?? ''))
  if (fees.some(leg => leg.direction === 'REMOVE' && boundary.has(leg.accountId ?? ''))) return 'expense'
  const removes = legs.filter(leg => leg.direction === 'REMOVE')
  const adds = legs.filter(leg => leg.direction === 'ADD')
  if (removes.length && adds.length) {
    if (!outside) return 'transfer'
    return removes.some(leg => boundary.has(leg.accountId ?? '')) ? 'moved-out' : 'moved-in'
  }
  if (removes.length === 1 && inside.some(leg => leg.id === removes[0].id)) return 'expense'
  if (adds.length === 1 && inside.some(leg => leg.id === adds[0].id)) return 'income'
  return 'hidden'
}

export function balances(legs: Leg[]): Record<string, number> {
  return legs.reduce<Record<string, number>>((result, leg) => {
    result[leg.holdingId] = (result[leg.holdingId] ?? 0) + (leg.direction === 'ADD' ? leg.qty : -leg.qty)
    return result
  }, {})
}

export function latestPrice(holdingId: string, date: string, prices: PricePoint[], legs: Leg[] = []): PricePoint | undefined {
  const tradePoints = legs.filter(leg => leg.holdingId === holdingId && leg.date <= date && leg.unitPrice > 0)
    .map(leg => ({ holdingId, date: leg.date, price: leg.unitPrice, priceCurrency: leg.priceCurrency }))
  return [...prices, ...tradePoints].filter(price => price.holdingId === holdingId && price.date <= date)
    .sort((a, b) => b.date.localeCompare(a.date))[0]
}

export function toTHB(amount: number, currency: string, date: string, prices: PricePoint[]): number {
  if (currency.toUpperCase() === 'THB') return amount
  const rate = latestPrice('fx-usdthb', date, prices)
  if (!rate) throw new Error(`No USD/THB price available on or before ${date}.`)
  return amount * rate.price
}

export function averageCost(legs: Leg[], holdingId: string, prices: PricePoint[] = []): number {
  const quantities: Record<string, number> = {}
  const costs: Record<string, number> = {}
  const groups = new Map<string, Leg[]>()
  for (const leg of [...legs].sort((a, b) => a.date.localeCompare(b.date))) groups.set(leg.groupId, [...(groups.get(leg.groupId) ?? []), leg])
  for (const group of groups.values()) {
    const cashAverages = Object.fromEntries(group.filter(leg => /cash-usd/i.test(leg.holdingId)).map(leg => [leg.holdingId, (costs[leg.holdingId] ?? 0) / (quantities[leg.holdingId] || 1)]))
    for (const leg of group) {
      if (leg.holdingId !== holdingId && !/cash-usd/i.test(leg.holdingId)) continue
      const currentQty = quantities[leg.holdingId] ?? 0
      const currentCost = costs[leg.holdingId] ?? 0
      if (leg.direction === 'REMOVE') {
        const removed = Math.min(leg.qty, currentQty)
        quantities[leg.holdingId] = currentQty - removed
        costs[leg.holdingId] = currentQty > 0 ? currentCost - removed * currentCost / currentQty : currentCost
      } else {
        const cashFunding = !/cash-usd/i.test(leg.holdingId) && leg.priceCurrency.toUpperCase() === 'USD'
          ? group.find(item => item.direction === 'REMOVE' && /cash-usd/i.test(item.holdingId)) : undefined
        const cashCostPerUnit = cashFunding ? cashAverages[cashFunding.holdingId] ?? 0 : 0
        const amount = leg.qty * leg.unitPrice
        const thb = cashFunding && cashCostPerUnit > 0
          ? cashFunding.qty * cashCostPerUnit
          : leg.priceCurrency.toUpperCase() === 'THB' ? amount : toTHB(amount, leg.priceCurrency, leg.date, prices)
        quantities[leg.holdingId] = currentQty + leg.qty
        costs[leg.holdingId] = currentCost + thb
      }
    }
  }
  const qty = quantities[holdingId] ?? 0
  return qty > 0 ? (costs[holdingId] ?? 0) / qty : 0
}

export function realizedProfit(legs: Leg[], periodStart: string, periodEnd: string, prices: PricePoint[] = []): number {
  let total = 0
  const groups = new Map<string, Leg[]>()
  for (const leg of legs) groups.set(leg.groupId, [...(groups.get(leg.groupId) ?? []), leg])
  for (const leg of legs) {
    if (leg.date < periodStart || leg.date > periodEnd) continue
    if (leg.direction === 'ADD' && /^(dividend|interest)$/i.test(leg.category ?? '')) total += toTHB(leg.qty * leg.unitPrice, leg.priceCurrency, leg.date, prices)
    if (leg.direction === 'REMOVE' && /^(fees?|tax)$/i.test(leg.category ?? '')) total -= toTHB(leg.qty * leg.unitPrice, leg.priceCurrency, leg.date, prices)
  }
  for (const group of groups.values()) {
    if (!group.some(leg => leg.date >= periodStart && leg.date <= periodEnd)) continue
    const sold = group.filter(leg => leg.direction === 'REMOVE' && !/cash/i.test(leg.holdingId) && !/^(fee|tax)$/i.test(leg.category ?? ''))
    const proceeds = group.filter(leg => leg.direction === 'ADD' && /cash/i.test(leg.holdingId))
    for (const sale of sold) {
      const historical = legs.filter(leg => leg.date < sale.date || (leg.date === sale.date && leg.groupId !== sale.groupId))
      const basis = sale.qty * averageCost(historical, sale.holdingId, prices)
      const revenue = proceeds.reduce((sum, item) => sum + toTHB(item.qty * item.unitPrice, item.priceCurrency, item.date, prices), 0)
      total += revenue - basis
    }
  }
  return total
}

export function unrealized(legs: Leg[], now: string, prices: PricePoint[]): number {
  const holdings = [...new Set(legs.map(leg => leg.holdingId))]
  return holdings.reduce((sum, holdingId) => {
    const qty = balances(legs)[holdingId] ?? 0
    if (/cash-thb/i.test(holdingId)) return sum
    if (/cash-usd/i.test(holdingId)) {
      const avgCost = averageCost(legs, holdingId, prices)
      return avgCost > 0 ? sum + toTHB(qty, 'USD', now, prices) - avgCost * qty : sum
    }
    const price = latestPrice(holdingId, now, prices, legs)
    if (!price || qty <= 0) return sum
    const basis = averageCost(legs, holdingId, prices) * qty
    return sum + toTHB(qty * price.price, price.priceCurrency, now, prices) - basis
  }, 0)
}

export const totalReturn = (endValue: number, startValue: number, netMoneyMovedIn: number): number => endValue - startValue - netMoneyMovedIn
export const transferLabel = (fromAssetClass: string, toAssetClass: string): 'Buy' | 'Sell' | 'Transfer' =>
  fromAssetClass === 'cash' && toAssetClass !== 'cash' ? 'Buy' : fromAssetClass !== 'cash' && toAssetClass === 'cash' ? 'Sell' : 'Transfer'

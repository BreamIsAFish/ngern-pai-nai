import type { Holding, Price } from '../bridge/types'
import type { Transaction } from '../transactions/model'
import { localDateValue } from '../transactions/time'

/** One saved leg of a transaction group, in the shape the ledger maths needs. */
export interface LedgerLeg {
  id: string
  groupId: string
  date: string
  time: string
  direction: 'ADD' | 'REMOVE'
  accountId: string
  holdingId: string
  qty: number
  unitPrice: number
  priceCurrency: string
  category: string | null
  note: string
  tag: string | null
  evidenceUrl: string | null
  /** Additional-cost line (fee, tax, shipping…) stored as an extra REMOVE leg. */
  cost: boolean
  /** Marked cost lines describe costs already included in the main transaction value. */
  markedCost: boolean
  costLabel: string
  legacyType?: Transaction['type']
  source: Transaction['source']
  /** Receipt fields kept so an edit does not lose them. */
  destination: string | null
  transactionNumber: string | null
  dateInferred: boolean
}

export interface LedgerGroup { groupId: string; date: string; time: string; legs: LedgerLeg[] }

export const ADJUSTMENT = 'Adjustment'
export const UNCATEGORIZED = 'Uncategorized'
export const FX_HOLDING = 'fx-usdthb'
const COST_PREFIX = 'cost:'

export const costMarker = (label: string) => `${COST_PREFIX}${label}`

const isAdjustment = (category: string | null) => (category ?? '').trim().toLowerCase() === ADJUSTMENT.toLowerCase()

/** Maps native/mock transaction rows (legacy rows included) to ledger legs. */
export function toLegs(rows: Transaction[]): LedgerLeg[] {
  return markLegacyCosts(rows.map(row => {
    const destination = row.destination ?? ''
    const cost = destination.startsWith(COST_PREFIX)
    const direction = row.direction ?? (row.type === 'income' ? 'ADD' : 'REMOVE')
    // Rows are saved in UTC; the ledger works in the phone's local days.
    const instant = new Date(`${row.date}T${row.time || '00:00:00'}Z`)
    const valid = !Number.isNaN(instant.getTime())
    return {
      id: row.id,
      groupId: row.groupId || row.id,
      date: valid ? localDateValue(instant) : row.date,
      time: valid ? instant.toTimeString().slice(0, 8) : row.time ?? '00:00:00',
      direction,
      accountId: row.accountId ?? 'kbank',
      holdingId: row.holdingId ?? 'kbank-cash-thb',
      qty: row.qty ?? row.amount,
      unitPrice: row.unitPrice ?? 1,
      priceCurrency: (row.priceCurrency ?? 'THB').toUpperCase(),
      category: row.category && row.category !== 'Transfer' ? row.category : null,
      note: row.note ?? '',
      tag: row.tag ?? null,
      evidenceUrl: row.evidenceUrl ?? null,
      cost,
      markedCost: cost,
      costLabel: cost ? destination.slice(COST_PREFIX.length) : '',
      legacyType: row.type,
      source: row.source,
      destination: cost ? null : row.destination ?? null,
      transactionNumber: row.transactionNumber ?? null,
      dateInferred: row.dateInferred ?? false,
    }
  }))
}

/** Fee/tax legs saved before cost lines had a marker still count as additional costs. */
function markLegacyCosts(legs: LedgerLeg[]): LedgerLeg[] {
  const sizes = new Map<string, number>()
  for (const leg of legs) sizes.set(leg.groupId, (sizes.get(leg.groupId) ?? 0) + 1)
  return legs.map(leg => !leg.cost && leg.direction === 'REMOVE' && (sizes.get(leg.groupId) ?? 0) > 1 && /^(fees?|tax)$/i.test(leg.category ?? '')
    ? { ...leg, cost: true, costLabel: '' }
    : leg)
}

export function groupLegs(legs: LedgerLeg[]): LedgerGroup[] {
  const map = new Map<string, LedgerLeg[]>()
  for (const leg of legs) map.set(leg.groupId, [...(map.get(leg.groupId) ?? []), leg])
  return [...map.entries()].map(([groupId, group]) => {
    const first = [...group].sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`))[0]
    return { groupId, date: first.date, time: first.time, legs: group }
  }).sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`))
}

// ---------- prices ----------

export interface Pricing { prices: Price[]; legs: LedgerLeg[]; holdings: Holding[] }

const holdingById = (holdings: Holding[], id: string) => holdings.find(holding => holding.holdingId === id)
const isForeignCash = (holding?: Holding) => holding?.assetClass === 'cash' && holding.priceCurrency.toUpperCase() !== 'THB'
const isThbCash = (holding?: Holding) => holding?.assetClass === 'cash' && holding.priceCurrency.toUpperCase() === 'THB'

/** Latest USD→THB rate on or before the date: saved prices first, then rates used in saved legs. */
export function fxRate(date: string, pricing: Pricing): number | undefined {
  const saved = pricing.prices.filter(price => price.holdingId === FX_HOLDING && price.date <= date)
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  const traded = pricing.legs.filter(leg => leg.date <= date && leg.priceCurrency === 'THB' && isForeignCash(holdingById(pricing.holdings, leg.holdingId)) && leg.unitPrice > 0)
    .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`))[0]
  if (saved && (!traded || saved.date >= traded.date)) return saved.price
  if (traded) return traded.unitPrice
  return undefined
}

export function toThb(amount: number, currency: string, date: string, pricing: Pricing): number {
  if (currency.toUpperCase() === 'THB' || amount === 0) return amount
  const rate = fxRate(date, pricing) ?? earliestFx(pricing)
  return rate ? amount * rate : 0
}

function earliestFx(pricing: Pricing): number | undefined {
  return pricing.prices.filter(price => price.holdingId === FX_HOLDING).sort((a, b) => a.date.localeCompare(b.date))[0]?.price
}

export interface Quote { price: number; currency: string; date: string; source: 'saved' | 'trade' | 'fixed' }

/** Latest price of one unit of a holding on or before the date (never a later price). */
export function quoteAt(holdingId: string, date: string, pricing: Pricing): Quote | undefined {
  const holding = holdingById(pricing.holdings, holdingId)
  if (isThbCash(holding)) return { price: 1, currency: 'THB', date, source: 'fixed' }
  if (isForeignCash(holding)) return { price: 1, currency: holding!.priceCurrency.toUpperCase(), date, source: 'fixed' }
  const saved = pricing.prices.filter(price => price.holdingId === holdingId && price.date <= date)
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  const traded = pricing.legs.filter(leg => leg.holdingId === holdingId && leg.date <= date && leg.unitPrice > 0 && !leg.cost)
    .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`))[0]
  if (saved && (!traded || saved.date >= traded.date)) return { price: saved.price, currency: saved.priceCurrency.toUpperCase(), date: saved.date, source: 'saved' }
  if (traded) return { price: traded.unitPrice, currency: traded.priceCurrency, date: traded.date, source: 'trade' }
  return undefined
}

/** THB value of a leg at its own date. */
export const legThb = (leg: LedgerLeg, pricing: Pricing) => toThb(leg.qty * leg.unitPrice, leg.priceCurrency, leg.date, pricing)

/** Market value in THB of a quantity of a holding at a date. */
export function marketThb(holdingId: string, qty: number, date: string, pricing: Pricing): number {
  if (qty === 0) return 0
  const quote = quoteAt(holdingId, date, pricing)
  if (!quote) return 0
  return toThb(qty * quote.price, quote.currency, date, pricing)
}

// ---------- balances & values ----------

export type Scope = string | 'all'

const inScope = (scope: Scope, holding?: Holding) => scope === 'all' ? true : holding?.accountId === scope

export function quantitiesAt(date: string, legs: LedgerLeg[]): Record<string, number> {
  const qty: Record<string, number> = {}
  for (const leg of legs) if (leg.date <= date && !leg.markedCost) qty[leg.holdingId] = (qty[leg.holdingId] ?? 0) + (leg.direction === 'ADD' ? leg.qty : -leg.qty)
  return qty
}

/** Total THB value of a scope at the end of a date. Negative balances count. */
export function valueAt(scope: Scope, date: string, pricing: Pricing): number {
  const qty = quantitiesAt(date, pricing.legs)
  let total = 0
  for (const [holdingId, amount] of Object.entries(qty)) {
    const holding = holdingById(pricing.holdings, holdingId)
    if (scope !== 'all') {
      const accountId = holding?.accountId ?? pricing.legs.find(leg => leg.holdingId === holdingId)?.accountId
      if (accountId !== scope) continue
    }
    total += marketThb(holdingId, amount, date, pricing)
  }
  return total
}

export const monthEnd = (month: string) => {
  const [year, monthNumber] = month.split('-').map(Number)
  return new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10)
}
export const previousMonthEnd = (month: string) => {
  const [year, monthNumber] = month.split('-').map(Number)
  return new Date(Date.UTC(year, monthNumber - 1, 0)).toISOString().slice(0, 10)
}

/** Card numbers: value at the end of the viewed month (capped at today) and the change during that month. */
export function cardFigures(scope: Scope, month: string, today: string, pricing: Pricing) {
  const end = monthEnd(month) < today ? monthEnd(month) : today
  const value = valueAt(scope, end, pricing)
  return { value, change: value - valueAt(scope, previousMonthEnd(month), pricing) }
}

// ---------- classification ----------

export type GroupKind = 'expense' | 'income' | 'transfer' | 'moved-out' | 'moved-in' | 'trade' | 'adjustment' | 'outside'

export interface GroupClassification {
  kind: GroupKind
  /** THB amount of the main (non-cost) part. */
  amount: number
  category: string
  /** Cost lines that count as spending (their account is inside the boundary). */
  costs: { category: string; amount: number; label: string }[]
}

const mainLegs = (group: LedgerGroup) => group.legs.filter(leg => !leg.cost)
const firstCategory = (legs: LedgerLeg[]) => legs.find(leg => leg.category)?.category ?? null

/** How a group counts for spending/income, seen from a set of accounts (the boundary). */
export function classify(group: LedgerGroup, boundary: Set<string>, pricing: Pricing): GroupClassification {
  const main = mainLegs(group)
  const costs = group.legs.filter(leg => leg.cost && boundary.has(leg.accountId))
    .map(leg => ({ category: leg.category ?? 'Fees', amount: legThb(leg, pricing), label: leg.costLabel }))
  const removes = main.filter(leg => leg.direction === 'REMOVE')
  const adds = main.filter(leg => leg.direction === 'ADD')
  const sum = (legs: LedgerLeg[]) => legs.reduce((total, leg) => total + legThb(leg, pricing), 0)
  const insideRemoves = removes.filter(leg => boundary.has(leg.accountId))
  const insideAdds = adds.filter(leg => boundary.has(leg.accountId))
  const category = firstCategory(main)
  if (!main.length) return { kind: 'outside', amount: 0, category: '', costs }
  if (legacyTransfer(group)) return { kind: insideRemoves.length ? 'transfer' : 'outside', amount: sum(insideRemoves), category: 'Transfer', costs }
  if (isAdjustment(category)) return { kind: 'adjustment', amount: sum(insideAdds) - sum(insideRemoves), category: ADJUSTMENT, costs }
  if (removes.length && adds.length) {
    const sameAccount = new Set(main.map(leg => leg.accountId)).size === 1
    if (sameAccount) return { kind: insideRemoves.length ? 'trade' : 'outside', amount: sum(removes), category: category ?? '', costs }
    if (insideRemoves.length && insideAdds.length) return { kind: 'transfer', amount: sum(insideRemoves), category: category ?? 'Transfer', costs }
    if (insideRemoves.length) return { kind: 'moved-out', amount: sum(insideRemoves), category: category ?? '', costs }
    if (insideAdds.length) return { kind: 'moved-in', amount: sum(insideAdds), category: category ?? '', costs }
    return { kind: 'outside', amount: 0, category: category ?? '', costs }
  }
  if (insideRemoves.length) return { kind: 'expense', amount: sum(insideRemoves), category: category ?? UNCATEGORIZED, costs }
  if (insideAdds.length) return { kind: 'income', amount: sum(insideAdds), category: category ?? UNCATEGORIZED, costs }
  return { kind: 'outside', amount: 0, category: category ?? '', costs }
}

const legacyTransfer = (group: LedgerGroup) => group.legs.length === 1 && group.legs[0].legacyType === 'transfer'

export interface SpendingSummary {
  expense: Record<string, number>
  income: Record<string, number>
  expenseGroups: Record<string, number>
  incomeGroups: Record<string, number>
  transfers: number
  transferCount: number
  movedOut: number
  movedIn: number
}

export function summarize(groups: LedgerGroup[], boundary: Set<string>, pricing: Pricing): SpendingSummary {
  const summary: SpendingSummary = { expense: {}, income: {}, expenseGroups: {}, incomeGroups: {}, transfers: 0, transferCount: 0, movedOut: 0, movedIn: 0 }
  const add = (bucket: Record<string, number>, key: string, amount: number) => { bucket[key] = (bucket[key] ?? 0) + amount }
  for (const group of groups) {
    const result = classify(group, boundary, pricing)
    for (const cost of result.costs) { add(summary.expense, cost.category, cost.amount); add(summary.expenseGroups, cost.category, 1) }
    if (result.kind === 'expense') { add(summary.expense, result.category, result.amount); add(summary.expenseGroups, result.category, 1) }
    else if (result.kind === 'income') { add(summary.income, result.category, result.amount); add(summary.incomeGroups, result.category, 1) }
    else if (result.kind === 'transfer') { summary.transfers += result.amount; summary.transferCount += 1 }
    else if (result.kind === 'moved-out') summary.movedOut += result.amount
    else if (result.kind === 'moved-in') summary.movedIn += result.amount
  }
  return summary
}

// ---------- cost basis & profit ----------

export interface ProfitEvent { date: string; holdingId: string; realized: number }

interface BasisState { qty: Record<string, number>; cost: Record<string, number>; events: ProfitEvent[] }

const tracked = (holdingId: string, holdings: Holding[]) => holdingById(holdings, holdingId)?.trackProfit ?? false

/** Walks every group in date order and keeps a moving-average THB cost for tracked holdings. */
export function basisUntil(date: string, pricing: Pricing): BasisState {
  const state: BasisState = { qty: {}, cost: {}, events: [] }
  const groups = groupLegs(pricing.legs.filter(leg => leg.date <= date)).reverse()
  const avg = (id: string) => (state.qty[id] ?? 0) > 0 ? (state.cost[id] ?? 0) / state.qty[id] : 0
  const change = (id: string, qty: number, cost: number) => { state.qty[id] = (state.qty[id] ?? 0) + qty; state.cost[id] = (state.cost[id] ?? 0) + cost }
  for (const group of groups) {
    const main = group.legs.filter(leg => !leg.cost)
    const removes = main.filter(leg => leg.direction === 'REMOVE')
    const adds = main.filter(leg => leg.direction === 'ADD')
    // Book value of what left: tracked holdings leave at their average cost, others at market value.
    let basisIn = 0
    const removedBasis = new Map<LedgerLeg, number>()
    for (const leg of removes) {
      if (tracked(leg.holdingId, pricing.holdings)) {
        const basis = avg(leg.holdingId) * leg.qty
        change(leg.holdingId, -leg.qty, -basis)
        if (adds.length && holdingById(pricing.holdings, leg.holdingId)?.assetClass !== 'cash') {
          // Selling an asset realizes its gain; what comes back starts at market value.
          const market = legThb(leg, pricing)
          state.events.push({ date: group.date, holdingId: leg.holdingId, realized: market - basis })
          basisIn += market
        } else {
          // Spending tracked cash carries its THB cost into what it buys.
          basisIn += basis
          removedBasis.set(leg, basis)
        }
      } else basisIn += legThb(leg, pricing)
    }
    const addValues = adds.map(leg => legThb(leg, pricing))
    const addTotal = addValues.reduce((sum, value) => sum + value, 0)
    adds.forEach((leg, index) => {
      const share = addTotal > 0 ? addValues[index] / addTotal : 1 / adds.length
      const cost = removes.length ? basisIn * share : addValues[index]
      if (tracked(leg.holdingId, pricing.holdings)) change(leg.holdingId, leg.qty, cost)
      else {
        const source = removes.find(remove => removedBasis.has(remove))
        if (source) state.events.push({ date: group.date, holdingId: source.holdingId, realized: addValues[index] - cost })
      }
    })
    if (!adds.length) {
      for (const leg of removes) if (tracked(leg.holdingId, pricing.holdings)) {
        const basis = removedBasis.get(leg) ?? 0
        state.events.push({ date: group.date, holdingId: leg.holdingId, realized: legThb(leg, pricing) - basis })
      }
    }
    // Cost lines leave tracked holdings at average cost; any FX difference is realized.
    for (const leg of group.legs.filter(item => item.cost && !item.markedCost)) {
      if (!tracked(leg.holdingId, pricing.holdings)) continue
      const basis = avg(leg.holdingId) * leg.qty
      change(leg.holdingId, -leg.qty, -basis)
      state.events.push({ date: group.date, holdingId: leg.holdingId, realized: legThb(leg, pricing) - basis })
    }
  }
  return state
}

export interface HoldingPosition {
  holding: Holding
  qty: number
  quote?: Quote
  valueThb: number
  costThb: number
  avgCostThb: number
  unrealizedThb: number
  percent: number
}

export function positions(scope: Scope, date: string, pricing: Pricing, onlyTracked = true): HoldingPosition[] {
  const basis = basisUntil(date, pricing)
  const qty = quantitiesAt(date, pricing.legs)
  return pricing.holdings
    .filter(holding => holding.holdingId !== FX_HOLDING && inScope(scope, holding) && (!onlyTracked || holding.trackProfit))
    .filter(holding => !holding.archived || (qty[holding.holdingId] ?? 0) !== 0)
    .map(holding => {
      const amount = qty[holding.holdingId] ?? 0
      const valueThb = marketThb(holding.holdingId, amount, date, pricing)
      const costThb = holding.trackProfit ? basis.cost[holding.holdingId] ?? 0 : valueThb
      const unrealizedThb = holding.trackProfit ? valueThb - costThb : 0
      return { holding, qty: amount, quote: quoteAt(holding.holdingId, date, pricing), valueThb, costThb, avgCostThb: amount ? costThb / amount : 0, unrealizedThb, percent: costThb ? unrealizedThb / Math.abs(costThb) * 100 : 0 }
    })
}

export interface ProfitSummary { realized: number; unrealized: number; unrealizedChange: number; dividends: number; costs: number; totalReturn: number }

const dayBefore = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)

export function profit(scope: Scope, start: string, end: string, pricing: Pricing): ProfitSummary {
  const scopeHolding = (id: string) => { const holding = holdingById(pricing.holdings, id); return Boolean(holding?.trackProfit && inScope(scope, holding)) }
  const unrealizedAt = (date: string) => positions(scope, date, pricing).reduce((sum, item) => sum + item.unrealizedThb, 0)
  const realized = basisUntil(end, pricing).events.filter(event => event.date >= start && event.date <= end && scopeHolding(event.holdingId))
    .reduce((sum, event) => sum + event.realized, 0)
  let dividends = 0
  let costs = 0
  for (const group of groupLegs(pricing.legs.filter(leg => leg.date >= start && leg.date <= end))) {
    if (!group.legs.some(leg => scopeHolding(leg.holdingId))) continue
    for (const leg of group.legs) {
      if (leg.cost) { if (scope === 'all' || leg.accountId === scope) costs += legThb(leg, pricing); continue }
      if (leg.direction === 'ADD' && /^(dividend|interest)$/i.test(leg.category ?? '') && scopeHolding(leg.holdingId)) dividends += legThb(leg, pricing)
    }
  }
  // Dividends arrive at market value, so they add no unrealized gain; they are reported on their own line.
  const unrealized = unrealizedAt(end)
  const unrealizedChange = unrealized - unrealizedAt(dayBefore(start))
  return { realized, unrealized, unrealizedChange, dividends, costs, totalReturn: realized + unrealizedChange + dividends - costs }
}

/** Value of the tracked holdings in a scope over a period; empty when there is not enough to draw. */
export function valueSeries(scope: Scope, start: string, end: string, pricing: Pricing): { date: string; value: number }[] {
  const dates = new Set<string>([start, end])
  for (const leg of pricing.legs) if (leg.date >= start && leg.date <= end) dates.add(leg.date)
  for (const price of pricing.prices) if (price.date >= start && price.date <= end) dates.add(price.date)
  const points = [...dates].sort().map(date => ({ date, value: positions(scope, date, pricing).reduce((sum, item) => sum + item.valueThb, 0) }))
  const nonZero = points.filter(point => point.value !== 0)
  return nonZero.length < 2 ? [] : points
}

// ---------- labels ----------

export interface Describe { holdings: Holding[]; accountName(id: string): string }

const unitLabel = (holding?: Holding) => holding ? (holding.assetClass === 'cash' ? holding.priceCurrency.toUpperCase() : holding.name) : ''

/** A short title for a group when it has no category. */
export function describeGroup(group: LedgerGroup, ctx: Describe): string {
  const main = group.legs.filter(leg => !leg.cost)
  const category = firstCategory(main)
  if (category) return category
  const removes = main.filter(leg => leg.direction === 'REMOVE')
  const adds = main.filter(leg => leg.direction === 'ADD')
  const holding = (leg: LedgerLeg) => holdingById(ctx.holdings, leg.holdingId)
  const fmt = (value: number) => Number(value.toFixed(6)).toLocaleString('en-US', { maximumFractionDigits: 6 })
  if (removes.length && adds.length) {
    const from = removes[0], to = adds[0]
    const fromHolding = holding(from), toHolding = holding(to)
    if (from.accountId === to.accountId) {
      if (fromHolding?.assetClass === 'cash' && toHolding?.assetClass !== 'cash') return `Buy ${unitLabel(toHolding)} ${fmt(to.qty)}`
      if (fromHolding?.assetClass !== 'cash' && toHolding?.assetClass === 'cash') return `Sell ${unitLabel(fromHolding)} ${fmt(from.qty)}`
      return `${unitLabel(fromHolding)} → ${unitLabel(toHolding)}`
    }
    return `${ctx.accountName(from.accountId)} → ${ctx.accountName(to.accountId)}`
  }
  if (legacyTransfer(group)) return main[0].note || 'Transfer'
  return group.legs[0].note || UNCATEGORIZED
}

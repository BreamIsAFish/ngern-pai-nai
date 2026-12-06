import type { Account, Holding } from '../bridge/types'
import { costMarker, fxRate, quoteAt, type LedgerGroup, type LedgerLeg, type Pricing } from '../ledger/engine'
import type { LegInput } from '../ledger/sampleData'
import { localDateValue, localTimeValue } from '../transactions/time'

export type EntryMode = 'remove' | 'add' | 'move'

export interface SideDraft { accountId: string; holdingId: string; qty: string; price: string }
export interface CostDraft { key: string; amount: string; holdingId: string; category: string; label: string }

export interface LedgerDraft {
  mode: EntryMode
  from: SideDraft
  to: SideDraft
  localDate: string
  localTime: string
  note: string
  tag: string | null
  category: string
  evidenceUrl: string
  costs: CostDraft[]
  /** Receipt fields carried through an edit. */
  carry: { destination: string | null; transactionNumber: string | null; source: 'manual' | 'receipt_ai'; dateInferred: boolean }
}

export type PriceKind = 'none' | 'rate' | 'unit'

const byId = (holdings: Holding[], id: string) => holdings.find(holding => holding.holdingId === id)
export const isThbCash = (holding?: Holding) => holding?.assetClass === 'cash' && holding.priceCurrency.toUpperCase() === 'THB'
export const isForeignCash = (holding?: Holding) => holding?.assetClass === 'cash' && holding.priceCurrency.toUpperCase() !== 'THB'

/** THB cash needs no price; foreign cash takes a rate in THB; anything else a price per unit. */
export const priceKind = (holding?: Holding): PriceKind => !holding || isThbCash(holding) ? 'none' : isForeignCash(holding) ? 'rate' : 'unit'

export const currencySymbol = (currency: string) => currency.toUpperCase() === 'USD' ? '$' : currency.toUpperCase() === 'THB' ? '฿' : `${currency.toUpperCase()} `

export const cashHoldingOf = (accountId: string, holdings: Holding[]) =>
  holdings.find(holding => holding.accountId === accountId && !holding.archived && holding.assetClass === 'cash')
  ?? holdings.find(holding => holding.accountId === accountId && !holding.archived)

export const num = (value: string) => {
  const parsed = Number(value.replace(/,/g, ''))
  return value.trim() !== '' && Number.isFinite(parsed) ? parsed : NaN
}

/** Plain decimal text accepted by amount, quantity and price fields: no sign, commas or letters, up to 8 decimals (fractional shares, gold, rates). */
export const isValidAmountInput = (value: string) => /^(?:\d+(?:\.\d{0,8})?|\.\d{1,8})?$/.test(value)

const trim = (value: number, digits = 6) => String(Number(value.toFixed(digits)))

/** Rate used for USD amounts in this draft: a USD cash side's rate first, then the latest saved rate. */
export function draftFx(draft: LedgerDraft, holdings: Holding[], pricing: Pricing): number {
  for (const side of sidesInUse(draft)) {
    if (priceKind(byId(holdings, side.holdingId)) === 'rate' && num(side.price) > 0) return num(side.price)
  }
  return fxRate(draft.localDate, pricing) ?? 35
}

export const sidesInUse = (draft: LedgerDraft) => draft.mode === 'move' ? [draft.from, draft.to] : draft.mode === 'remove' ? [draft.from] : [draft.to]

/** THB value of one unit of the side's holding. */
export function unitThb(side: SideDraft, holdings: Holding[], fx: number): number {
  const holding = byId(holdings, side.holdingId)
  const kind = priceKind(holding)
  if (kind === 'none') return 1
  if (kind === 'rate') return num(side.price)
  return num(side.price) * (holding!.priceCurrency.toUpperCase() === 'THB' ? 1 : fx)
}

export const sideThb = (side: SideDraft, holdings: Holding[], fx: number) => num(side.qty) * unitThb(side, holdings, fx)

/** Starting price for a holding: the saved rate or latest price on or before the date. */
export function defaultPrice(holdingId: string, date: string, holdings: Holding[], pricing: Pricing): string {
  const holding = byId(holdings, holdingId)
  const kind = priceKind(holding)
  if (kind === 'none') return '1'
  if (kind === 'rate') { const rate = fxRate(date, pricing); return rate ? trim(rate, 4) : '' }
  const quote = quoteAt(holdingId, date, pricing)
  return quote ? trim(quote.price, 6) : ''
}

/** Fills the To amount so both sides hold the same value. */
export function linkToAmount(draft: LedgerDraft, holdings: Holding[], pricing: Pricing): LedgerDraft {
  if (draft.mode !== 'move') return draft
  const fx = draftFx(draft, holdings, pricing)
  const value = sideThb(draft.from, holdings, fx)
  const unit = unitThb(draft.to, holdings, fx)
  if (!(value > 0) || !(unit > 0)) return draft
  return { ...draft, to: { ...draft.to, qty: trim(value / unit, priceKind(byId(holdings, draft.to.holdingId)) === 'unit' ? 6 : 2) } }
}

/** After the To amount is typed, works out the To rate or price that keeps both sides equal. */
export function linkToPrice(draft: LedgerDraft, holdings: Holding[], pricing: Pricing): LedgerDraft {
  if (draft.mode !== 'move') return draft
  const holding = byId(holdings, draft.to.holdingId)
  const kind = priceKind(holding)
  const qty = num(draft.to.qty)
  if (kind === 'none' || !(qty > 0)) return draft
  const fx = kind === 'unit' ? draftFx(draft, holdings, pricing) : 1
  const value = sideThb(draft.from, holdings, draftFx(draft, holdings, pricing))
  if (!(value > 0)) return draft
  const perUnit = value / qty / (kind === 'unit' && holding!.priceCurrency.toUpperCase() !== 'THB' ? fx : 1)
  return { ...draft, to: { ...draft.to, price: trim(perUnit, kind === 'rate' ? 4 : 6) } }
}

export interface DraftContext { accounts: Account[]; holdings: Holding[]; pricing: Pricing; selectedAccount: string; now?: Date }

const newKey = () => Math.random().toString(36).slice(2, 9)

export function emptySide(accountId: string, ctx: DraftContext, date: string): SideDraft {
  const holding = cashHoldingOf(accountId, ctx.holdings)
  const holdingId = holding?.holdingId ?? ''
  return { accountId, holdingId, qty: priceKind(holding) === 'unit' ? '1' : '', price: holdingId ? defaultPrice(holdingId, date, ctx.holdings, ctx.pricing) : '' }
}

/** A blank entry: From = the selected account (or the first boundary account), To = another account. */
export function newDraft(ctx: DraftContext): LedgerDraft {
  const active = ctx.accounts.filter(account => !account.archived).sort((a, b) => a.order - b.order)
  const first = active.find(account => account.accountId === ctx.selectedAccount) ?? active.find(account => account.inDefaultBoundary) ?? active[0]
  const other = active.find(account => account.accountId !== first?.accountId)
  const now = ctx.now ?? new Date()
  const localDate = localDateValue(now)
  return {
    mode: 'remove',
    from: emptySide(first?.accountId ?? '', ctx, localDate),
    to: emptySide((first ?? other)?.accountId ?? '', ctx, localDate),
    localDate, localTime: localTimeValue(now), note: '', tag: null, category: '', evidenceUrl: '', costs: [],
    carry: { destination: null, transactionNumber: null, source: 'manual', dateInferred: false },
  }
}

function sideFromLeg(leg: LedgerLeg, ctx: DraftContext): SideDraft {
  const kind = priceKind(byId(ctx.holdings, leg.holdingId))
  // Older USD cash legs were priced at $1; show the rate of that day instead.
  const price = kind === 'none' ? '1' : kind === 'rate' && leg.priceCurrency !== 'THB' ? defaultPrice(leg.holdingId, leg.date, ctx.holdings, ctx.pricing) : trim(leg.unitPrice)
  return { accountId: leg.accountId, holdingId: leg.holdingId, qty: trim(leg.qty), price }
}

/** Turns a saved group back into a form. */
export function draftFromGroup(group: LedgerGroup, ctx: DraftContext): LedgerDraft {
  const main = group.legs.filter(leg => !leg.cost)
  const remove = main.find(leg => leg.direction === 'REMOVE')
  const add = main.find(leg => leg.direction === 'ADD')
  const mode: EntryMode = remove && add ? 'move' : add ? 'add' : 'remove'
  const first = main[0] ?? group.legs[0]
  const blank = newDraft({ ...ctx, selectedAccount: first.accountId, now: new Date(`${first.date}T${first.time}`) })
  return {
    ...blank,
    mode,
    from: remove ? sideFromLeg(remove, ctx) : blank.from,
    to: add ? sideFromLeg(add, ctx) : blank.to,
    localDate: first.date,
    localTime: first.time.slice(0, 5),
    note: first.note,
    tag: first.tag,
    category: main.find(leg => leg.category)?.category ?? '',
    evidenceUrl: first.evidenceUrl ?? '',
    costs: group.legs.filter(leg => leg.cost).map(leg => ({ key: newKey(), amount: trim(leg.qty), holdingId: leg.holdingId, category: leg.category ?? 'Fees', label: leg.costLabel })),
    carry: { destination: first.destination, transactionNumber: first.transactionNumber, source: first.source, dateInferred: first.dateInferred },
  }
}

export const newCost = (holdingId: string): CostDraft => ({ key: newKey(), amount: '', holdingId, category: 'Fees', label: '' })

export type DraftErrors = Partial<Record<'fromQty' | 'fromPrice' | 'toQty' | 'toPrice' | 'same' | 'date' | 'evidence' | 'holding', string>> & { costs?: Record<string, string> }

export function validateDraft(draft: LedgerDraft, holdings: Holding[], now = new Date()): DraftErrors {
  const errors: DraftErrors = {}
  const check = (side: SideDraft, prefix: 'from' | 'to') => {
    const holding = byId(holdings, side.holdingId)
    if (!holding) { errors.holding = 'Choose a holding'; return }
    if (!isValidAmountInput(side.qty) || !(num(side.qty) > 0)) errors[`${prefix}Qty`] = 'Enter an amount above 0'
    if (priceKind(holding) !== 'none' && (!isValidAmountInput(side.price) || !(num(side.price) > 0))) errors[`${prefix}Price`] = priceKind(holding) === 'rate' ? 'Enter the rate' : 'Enter a price'
  }
  if (draft.mode !== 'add') check(draft.from, 'from')
  if (draft.mode !== 'remove') check(draft.to, 'to')
  if (draft.mode === 'move' && draft.from.holdingId && draft.from.holdingId === draft.to.holdingId) errors.same = 'Choose a different holding to move to'
  const instant = new Date(`${draft.localDate}T${draft.localTime || '00:00'}:00`)
  if (Number.isNaN(instant.getTime())) errors.date = 'Choose a date'
  else if (instant.getTime() > now.getTime() + 60_000) errors.date = 'The date can’t be in the future'
  if (draft.evidenceUrl.trim() && !/^https?:\/\/\S+$/i.test(draft.evidenceUrl.trim())) errors.evidence = 'Use a link that starts with https://'
  const costErrors: Record<string, string> = {}
  for (const cost of draft.costs) {
    if (!isValidAmountInput(cost.amount) || !(num(cost.amount) > 0)) costErrors[cost.key] = 'Enter an amount above 0'
    else if (!byId(holdings, cost.holdingId)) costErrors[cost.key] = 'Choose who pays'
  }
  if (Object.keys(costErrors).length) errors.costs = costErrors
  return errors
}

export const hasErrors = (errors: DraftErrors) => Object.keys(errors).some(key => key !== 'costs') || Object.keys(errors.costs ?? {}).length > 0

/** Saved shape of one side: foreign cash keeps its rate in THB; assets keep their own price currency. */
function sideLeg(side: SideDraft, direction: 'ADD' | 'REMOVE', holdings: Holding[]) {
  const holding = byId(holdings, side.holdingId)!
  const kind = priceKind(holding)
  return {
    direction, accountId: holding.accountId ?? side.accountId, holdingId: holding.holdingId, qty: num(side.qty),
    unitPrice: kind === 'none' ? 1 : num(side.price),
    priceCurrency: kind === 'unit' ? holding.priceCurrency.toUpperCase() : 'THB',
  }
}

/** Turns a valid draft into the legs of one group. */
export function buildLegs(draft: LedgerDraft, holdings: Holding[], pricing: Pricing): LegInput[] {
  const instant = new Date(`${draft.localDate}T${draft.localTime || '00:00'}:00`).toISOString()
  const shared = {
    date: instant.slice(0, 10), time: instant.slice(11, 19), note: draft.note.trim(), tag: draft.tag,
    source: draft.carry.source, transactionNumber: draft.carry.transactionNumber, dateInferred: false,
  }
  const category = draft.category || null
  const evidenceUrl = draft.evidenceUrl.trim() || null
  const main = [
    ...(draft.mode !== 'add' ? [sideLeg(draft.from, 'REMOVE', holdings)] : []),
    ...(draft.mode !== 'remove' ? [sideLeg(draft.to, 'ADD', holdings)] : []),
  ].map(leg => ({ ...shared, ...leg, category, evidenceUrl, destination: draft.carry.destination }))
  const fx = draftFx(draft, holdings, pricing)
  const costs = draft.costs.map(cost => {
    const holding = byId(holdings, cost.holdingId)!
    const kind = priceKind(holding)
    const sameSide = sidesInUse(draft).find(side => side.holdingId === cost.holdingId)
    const unitPrice = kind === 'none' ? 1 : kind === 'rate' ? (sameSide ? num(sameSide.price) : fx) : (sameSide ? num(sameSide.price) : num(defaultPrice(holding.holdingId, draft.localDate, holdings, pricing)) || 1)
    return {
      ...shared, direction: 'REMOVE' as const, accountId: holding.accountId ?? '', holdingId: holding.holdingId, qty: num(cost.amount),
      unitPrice, priceCurrency: kind === 'unit' ? holding.priceCurrency.toUpperCase() : 'THB',
      category: cost.category || 'Fees', evidenceUrl: null, destination: costMarker(cost.label.trim()),
    }
  })
  return [...main, ...costs]
}

import type { Account, Holding, Price } from '../bridge/types'
import { costMarker, FX_HOLDING, fxRate, quoteAt, type LedgerGroup, type LedgerLeg, type Pricing } from '../ledger/engine'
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
  toQtyTouched: boolean
  toPriceTouched: boolean
  /** Receipt fields carried through an edit. */
  carry: { destination: string | null; transactionNumber: string | null; source: 'manual' | 'receipt_ai'; dateInferred: boolean }
}

export type PriceKind = 'none' | 'unit'

const byId = (holdings: Holding[], id: string) => holdings.find(holding => holding.holdingId === id)
export const isThbCash = (holding?: Holding) => holding?.assetClass === 'cash' && holding.priceCurrency.toUpperCase() === 'THB'
/** Cash has a fixed unit price of one in its own currency. */
export const priceKind = (holding?: Holding): PriceKind => !holding || holding.assetClass === 'cash' ? 'none' : 'unit'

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

const sideCurrency = (side: SideDraft, holdings: Holding[]) => byId(holdings, side.holdingId)?.priceCurrency.toUpperCase()

/** A USD/THB rate derived from both sides when the move crosses those currencies. */
export function derivedDraftFx(draft: LedgerDraft, holdings: Holding[]): number | undefined {
  if (draft.mode !== 'move' || !draft.toQtyTouched) return undefined
  const fromCurrency = sideCurrency(draft.from, holdings)
  const toCurrency = sideCurrency(draft.to, holdings)
  if (!fromCurrency || !toCurrency || fromCurrency === toCurrency) return undefined
  const thbSide = fromCurrency === 'THB' ? draft.from : toCurrency === 'THB' ? draft.to : undefined
  const usdSide = fromCurrency === 'USD' ? draft.from : toCurrency === 'USD' ? draft.to : undefined
  if (!thbSide || !usdSide) return undefined
  const thbValue = sideThb(thbSide, holdings, 1)
  const usdValue = num(usdSide.qty) * (priceKind(byId(holdings, usdSide.holdingId)) === 'unit' ? num(usdSide.price) : 1)
  const rate = Number((thbValue / usdValue).toFixed(2))
  return thbValue > 0 && usdValue > 0 && Number.isFinite(rate) && rate > 0 ? rate : undefined
}

/** Rate used for USD amounts: a rate derived from the move, then the latest saved rate. */
export function draftFx(draft: LedgerDraft, holdings: Holding[], pricing: Pricing): number {
  return derivedDraftFx(draft, holdings) ?? fxRate(draft.localDate, pricing) ?? 35
}

export const sidesInUse = (draft: LedgerDraft) => draft.mode === 'move' ? [draft.from, draft.to] : draft.mode === 'remove' ? [draft.from] : [draft.to]

/** THB value of one unit of the side's holding. */
export function unitThb(side: SideDraft, holdings: Holding[], fx: number): number {
  const holding = byId(holdings, side.holdingId)
  const kind = priceKind(holding)
  if (kind === 'none') return holding?.priceCurrency.toUpperCase() === 'THB' ? 1 : fx
  return num(side.price) * (holding!.priceCurrency.toUpperCase() === 'THB' ? 1 : fx)
}

export const sideThb = (side: SideDraft, holdings: Holding[], fx: number) => num(side.qty) * unitThb(side, holdings, fx)

/** Starting price for a holding: the saved rate or latest price on or before the date. */
export function defaultPrice(holdingId: string, date: string, holdings: Holding[], pricing: Pricing): string {
  const holding = byId(holdings, holdingId)
  const kind = priceKind(holding)
  if (kind === 'none') return '1'
  const quote = quoteAt(holdingId, date, pricing)
  return quote ? trim(quote.price, 6) : ''
}

/** Suggests a To amount while it remains untouched. */
export function linkToAmount(draft: LedgerDraft, holdings: Holding[], pricing: Pricing): LedgerDraft {
  if (draft.mode !== 'move' || draft.toQtyTouched) return draft
  const fx = fxRate(draft.localDate, pricing) ?? 35
  const value = sideThb(draft.from, holdings, fx)
  const unit = unitThb(draft.to, holdings, fx)
  if (!(value > 0) || !(unit > 0)) return draft
  return { ...draft, to: { ...draft.to, qty: trim(value / unit, priceKind(byId(holdings, draft.to.holdingId)) === 'unit' ? 6 : 2) } }
}

/** Suggests a To unit price while it remains untouched. */
export function linkToPrice(draft: LedgerDraft, holdings: Holding[], pricing: Pricing): LedgerDraft {
  if (draft.mode !== 'move' || draft.toPriceTouched) return draft
  const holding = byId(holdings, draft.to.holdingId)
  if (priceKind(holding) !== 'unit') return draft
  const saved = defaultPrice(draft.to.holdingId, draft.localDate, holdings, pricing)
  if (saved) return { ...draft, to: { ...draft.to, price: saved } }
  if (!draft.toQtyTouched || !(num(draft.to.qty) > 0)) return { ...draft, to: { ...draft.to, price: '' } }
  const fx = fxRate(draft.localDate, pricing) ?? 35
  const valueThb = sideThb(draft.from, holdings, fx)
  const targetValue = holding?.priceCurrency.toUpperCase() === 'USD' ? valueThb / fx : valueThb
  return targetValue > 0 ? { ...draft, to: { ...draft.to, price: trim(targetValue / num(draft.to.qty), 6) } } : draft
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
    localDate, localTime: localTimeValue(now), note: '', tag: null, category: '', evidenceUrl: '', costs: [], toQtyTouched: false, toPriceTouched: false,
    carry: { destination: null, transactionNumber: null, source: 'manual', dateInferred: false },
  }
}

function sideFromLeg(leg: LedgerLeg, ctx: DraftContext): SideDraft {
  const kind = priceKind(byId(ctx.holdings, leg.holdingId))
  const price = kind === 'none' ? '1' : trim(leg.unitPrice)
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
    toQtyTouched: Boolean(add), toPriceTouched: Boolean(add && priceKind(byId(ctx.holdings, add.holdingId)) === 'unit'),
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
    if (priceKind(holding) !== 'none' && (!isValidAmountInput(side.price) || !(num(side.price) > 0))) errors[`${prefix}Price`] = 'Enter a price'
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
function sideLeg(side: SideDraft, direction: 'ADD' | 'REMOVE', holdings: Holding[], fx: number) {
  const holding = byId(holdings, side.holdingId)!
  const kind = priceKind(holding)
  return {
    direction, accountId: holding.accountId ?? side.accountId, holdingId: holding.holdingId, qty: num(side.qty),
    unitPrice: kind === 'none' ? (holding.priceCurrency.toUpperCase() === 'THB' ? 1 : fx) : num(side.price),
    priceCurrency: kind === 'unit' ? holding.priceCurrency.toUpperCase() : 'THB',
  }
}

export interface BuiltDraft { legs: LegInput[]; fxPrice?: Price }

/** Turns a valid draft into ledger legs and an optional derived USD/THB price. */
export function buildLegs(draft: LedgerDraft, holdings: Holding[], pricing: Pricing): BuiltDraft {
  const instant = new Date(`${draft.localDate}T${draft.localTime || '00:00'}:00`).toISOString()
  const shared = {
    date: instant.slice(0, 10), time: instant.slice(11, 19), note: draft.note.trim(), tag: draft.tag,
    source: draft.carry.source, transactionNumber: draft.carry.transactionNumber, dateInferred: false,
  }
  const category = draft.category || null
  const evidenceUrl = draft.evidenceUrl.trim() || null
  const derivedFx = derivedDraftFx(draft, holdings)
  const fx = derivedFx ?? draftFx(draft, holdings, pricing)
  const main = [
    ...(draft.mode !== 'add' ? [sideLeg(draft.from, 'REMOVE', holdings, fx)] : []),
    ...(draft.mode !== 'remove' ? [sideLeg(draft.to, 'ADD', holdings, fx)] : []),
  ].map(leg => ({ ...shared, ...leg, category, evidenceUrl, destination: draft.carry.destination }))
  const costs = draft.costs.map(cost => {
    const holding = byId(holdings, cost.holdingId)!
    const kind = priceKind(holding)
    const sameSide = sidesInUse(draft).find(side => side.holdingId === cost.holdingId)
    const unitPrice = kind === 'none' ? (holding.priceCurrency.toUpperCase() === 'THB' ? 1 : fx) : (sameSide ? num(sameSide.price) : num(defaultPrice(holding.holdingId, draft.localDate, holdings, pricing)) || 1)
    return {
      ...shared, direction: 'REMOVE' as const, accountId: holding.accountId ?? '', holdingId: holding.holdingId, qty: num(cost.amount),
      unitPrice, priceCurrency: kind === 'unit' ? holding.priceCurrency.toUpperCase() : 'THB',
      category: cost.category || 'Fees', evidenceUrl: null, destination: costMarker(cost.label.trim()),
    }
  })
  return {
    legs: [...main, ...costs],
    ...(derivedFx ? { fxPrice: { date: shared.date, holdingId: FX_HOLDING, price: derivedFx, priceCurrency: 'THB', source: 'manual' } } : {}),
  }
}

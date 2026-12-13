import { describe, expect, it } from 'vitest'
import { toLegs, groupLegs, type Pricing } from '../ledger/engine'
import { sampleAccounts, sampleHoldings, samplePrices } from '../ledger/sampleData'
import { buildLegs, defaultPrice, derivedDraftFx, draftFromGroup, isValidAmountInput, linkFromAmount, linkToAmount, linkToPrice, newCost, newDraft, priceKind, validateDraft, type DraftContext, type LedgerDraft } from './ledgerDraft'
import type { Transaction } from '../transactions/model'

const pricing: Pricing = { legs: [], prices: samplePrices, holdings: sampleHoldings }
const accounts = sampleAccounts.map((account, index) => ({ ...account, order: index + 1 }))
const ctx: DraftContext = { accounts, holdings: sampleHoldings, pricing, selectedAccount: 'kbank', now: new Date('2026-12-05T10:00:00') }
const base = () => newDraft(ctx)

describe('new entries', () => {
  it.each(['', 'other'])('uses per-unit pricing for asset class %s', assetClass => {
    expect(priceKind({ ...sampleHoldings[4], assetClass })).toBe('unit')
  })

  it.each(['', '0', '200', '12.3', '.5', '0.423729', '34.215'])('accepts the amount input %s', value => {
    expect(isValidAmountInput(value)).toBe(true)
  })

  it.each(['-20', '12a', '1,000', '0.123456789', '1.2.3', ' '])('rejects the malformed amount input %s', value => {
    expect(isValidAmountInput(value)).toBe(false)
  })

  it('rejects malformed draft amounts even when numeric parsing would otherwise accept them', () => {
    const draft = { ...base(), from: { ...base().from, qty: '1,000' } }
    expect(validateDraft(draft, sampleHoldings, new Date('2026-12-05T11:00:00')).fromQty).toBeTruthy()
  })

  it('starts as a Remove from the selected account with unit defaults', () => {
    const draft = base()
    expect(draft.mode).toBe('remove')
    expect(draft.from).toEqual({ accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: '1', price: '1' })
    expect(validateDraft(draft, sampleHoldings, new Date('2026-12-05T11:00:00'))).toEqual({})
  })

  it('shows quantity and unit price for legacy cash and suggests its unit price as one', () => {
    expect(priceKind(sampleHoldings.find(item => item.holdingId === 'kbank-cash-thb'))).toBe('unit')
    expect(base().from.price).toBe('1')
  })

  it('leaves an account with no holdings ready for a new holding', () => {
    const emptyContext = { ...ctx, holdings: [] }
    expect(newDraft(emptyContext).from).toEqual({ accountId: 'kbank', holdingId: '', qty: '', price: '' })
  })

  it('suggests saved prices first, then one only when a cash or account currency matches', () => {
    const unpricedUsd = { ...sampleHoldings[4], holdingId: 'unpriced-usd', accountId: 'kbank', priceCurrency: 'USD', assetClass: 'other' }
    const unpricedThb = { ...unpricedUsd, holdingId: 'unpriced-thb', priceCurrency: 'THB' }
    const savedUsd = { ...unpricedUsd, holdingId: 'saved-usd' }
    const withSavedPrice = { ...pricing, prices: [...pricing.prices, { date: '2026-12-05', holdingId: 'saved-usd', price: 12, priceCurrency: 'USD', source: 'manual' as const }] }
    expect(defaultPrice(unpricedUsd.holdingId, '2026-12-05', [unpricedUsd], pricing, accounts)).toBe('')
    expect(defaultPrice(unpricedThb.holdingId, '2026-12-05', [unpricedThb], pricing, accounts)).toBe('1')
    expect(defaultPrice(savedUsd.holdingId, '2026-12-05', [savedUsd], withSavedPrice, accounts)).toBe('12')
    expect(defaultPrice('dime-cash-usd', '2026-12-05', sampleHoldings, pricing, accounts)).toBe('1')
  })

  it('suggests a saved target quote before deriving price from source value and target quantity', () => {
    const target = { ...sampleHoldings[4], holdingId: 'target-no-quote', accountId: 'dime', priceCurrency: 'USD', assetClass: 'other' }
    const draft: LedgerDraft = {
      ...base(), mode: 'move', toQtyTouched: true,
      from: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '100', price: '1' },
      to: { accountId: 'dime', holdingId: target.holdingId, qty: '2', price: '' },
    }
    expect(linkToPrice(draft, [...sampleHoldings, target], pricing, accounts).to.price).toBe('50')
    const quoted = { ...pricing, prices: [...pricing.prices, { date: '2026-12-05', holdingId: target.holdingId, price: 77, priceCurrency: 'USD', source: 'manual' as const }] }
    expect(linkToPrice(draft, [...sampleHoldings, target], quoted, accounts).to.price).toBe('77')
  })

  it('derives a USD target price from THB using the latest FX quote and preserves touched prices', () => {
    const target = { ...sampleHoldings[4], holdingId: 'target-no-quote', accountId: 'kbank', priceCurrency: 'USD', assetClass: 'other' }
    const draft: LedgerDraft = {
      ...base(), mode: 'move', toQtyTouched: true,
      from: { accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: '3420', price: '1' },
      to: { accountId: 'kbank', holdingId: target.holdingId, qty: '2', price: '' },
    }
    expect(linkToPrice(draft, [...sampleHoldings, target], pricing, accounts).to.price).toBe('50')
    expect(linkToPrice({ ...draft, toPriceTouched: true, to: { ...draft.to, price: '49' } }, [...sampleHoldings, target], pricing, accounts).to.price).toBe('49')
  })

  it('saves a Remove with no category as one uncategorised leg', () => {
    const legs = buildLegs({ ...base(), from: { ...base().from, qty: '250' } }, sampleHoldings, pricing).legs
    expect(legs).toHaveLength(1)
    expect(legs[0]).toMatchObject({ direction: 'REMOVE', accountId: 'kbank', qty: 250, unitPrice: 1, priceCurrency: 'THB', category: null })
  })

  it('keeps the entered USD amount and derives the rate for the leg and price quote', () => {
    let draft: LedgerDraft = { ...base(), mode: 'move', from: { ...base().from, qty: '10000' }, to: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '', price: '1' } }
    draft = linkToAmount(draft, sampleHoldings, pricing)
    draft = { ...draft, to: { ...draft.to, qty: '295.51' }, toQtyTouched: true }
    expect(draft.to.qty).toBe('295.51')
    expect(derivedDraftFx(draft, sampleHoldings)).toBe(33.84)
    const built = buildLegs(draft, sampleHoldings, pricing)
    const legs = built.legs
    expect(legs.map(leg => [leg.direction, leg.holdingId, leg.qty, leg.unitPrice, leg.priceCurrency])).toEqual([
      ['REMOVE', 'kbank-cash-thb', 10000, 1, 'THB'],
      ['ADD', 'dime-cash-usd', 295.51, 1, 'USD'],
    ])
    expect(built.fxPrice).toMatchObject({ date: draft.localDate, holdingId: 'fx-usdthb', price: 33.84, priceCurrency: 'THB', source: 'manual' })
  })

  it('keeps cash unit prices at one when the entered amount derives an exchange rate', () => {
    const draft: LedgerDraft = {
      ...base(), mode: 'move', toQtyTouched: true,
      from: { accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: '10000', price: '1' },
      to: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '295.51', price: '1' },
    }
    const linked = linkToPrice(draft, sampleHoldings, pricing, accounts)
    expect(linked.to.price).toBe('1')
    expect(derivedDraftFx(linked, sampleHoldings)).toBe(33.84)
  })

  it('suggests a To amount only before the user edits that amount', () => {
    const draft: LedgerDraft = { ...base(), mode: 'move', from: { ...base().from, qty: '10000' }, to: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '', price: '1' } }
    const suggested = linkToAmount(draft, sampleHoldings, pricing)
    expect(suggested.to.qty).toBe('292.397661')
    const edited = { ...suggested, to: { ...suggested.to, qty: '295.51' }, toQtyTouched: true }
    expect(linkToAmount(edited, sampleHoldings, pricing).to.qty).toBe('295.51')
  })

  it('suggests an untouched From quantity when the To amount is entered first', () => {
    const draft: LedgerDraft = {
      ...base(), mode: 'move', toQtyTouched: true,
      from: { accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: '1', price: '1' },
      to: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '100', price: '1' },
    }
    expect(linkFromAmount(draft, sampleHoldings, pricing).from.qty).toBe('3420')
    const touched = { ...draft, fromQtyTouched: true, from: { ...draft.from, qty: '3000' } }
    expect(linkFromAmount(touched, sampleHoldings, pricing).from.qty).toBe('3000')
  })

  it('derives the same USD/THB rate when moving USD cash to THB cash', () => {
    const draft: LedgerDraft = {
      ...base(), mode: 'move', toQtyTouched: true,
      from: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '295.51', price: '1' },
      to: { accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: '10000', price: '1' },
    }
    const built = buildLegs(draft, sampleHoldings, pricing)
    expect(derivedDraftFx(draft, sampleHoldings)).toBe(33.84)
    expect(built.legs[0]).toMatchObject({ holdingId: 'dime-cash-usd', unitPrice: 1, priceCurrency: 'USD' })
    expect(built.fxPrice?.price).toBe(33.84)
  })

  it('derives the rate for a USD holding bought with THB cash', () => {
    const draft: LedgerDraft = {
      ...base(), mode: 'move', toQtyTouched: true,
      from: { accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: '3384', price: '1' },
      to: { accountId: 'dime', holdingId: 'dime-nvda', qty: '0.5', price: '200' },
    }
    const built = buildLegs(draft, sampleHoldings, pricing)
    expect(derivedDraftFx(draft, sampleHoldings)).toBe(33.84)
    expect(built.legs[1]).toMatchObject({ holdingId: 'dime-nvda', unitPrice: 200, priceCurrency: 'USD' })
    expect(built.fxPrice?.price).toBe(33.84)
  })

  it('splits the From total into purchase value and a fee removal', () => {
    const draft: LedgerDraft = {
      ...base(), mode: 'move',
      from: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '450.50', price: '1' },
      to: { accountId: 'dime', holdingId: 'dime-nvda', qty: '2.5', price: '180' },
      costs: [{ ...newCost('dime-cash-usd'), amount: '0.50', label: 'Commission' }],
    }
    const legs = buildLegs(draft, sampleHoldings, pricing).legs
    expect(legs.map(leg => [leg.direction, leg.holdingId, leg.qty, leg.unitPrice, leg.priceCurrency, leg.category, leg.destination])).toEqual([
      ['REMOVE', 'dime-cash-usd', 450, 1, 'USD', null, null],
      ['ADD', 'dime-nvda', 2.5, 180, 'USD', null, null],
      ['REMOVE', 'dime-cash-usd', 0.5, 1, 'USD', 'Fees', 'cost:Commission'],
    ])
  })

  it('rejects fees that reach the total amount leaving From', () => {
    const draft: LedgerDraft = {
      ...base(), from: { ...base().from, qty: '5' },
      costs: [{ ...newCost('kbank-cash-thb'), amount: '5' }],
    }
    expect(validateDraft(draft, sampleHoldings, new Date('2026-12-05T11:00:00')).costs).toMatchObject({
      [draft.costs[0].key]: 'Fees must be less than the From amount',
    })
  })

  it('rejects moving a holding into itself and future dates', () => {
    const draft: LedgerDraft = { ...base(), mode: 'move', from: { ...base().from, qty: '1' }, to: { ...base().from, qty: '1' }, localDate: '2026-12-09' }
    const errors = validateDraft(draft, sampleHoldings, new Date('2026-12-05T11:00:00'))
    expect(errors.same).toBeTruthy()
    expect(errors.date).toBeTruthy()
  })
})

describe('editing', () => {
  it('turns a saved group back into the same legs', () => {
    const draft: LedgerDraft = {
      ...base(), mode: 'move', note: 'Buy NVDA', category: '',
      from: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '100', price: '1' },
      to: { accountId: 'dime', holdingId: 'dime-nvda', qty: '0.5', price: '200' },
      costs: [{ ...newCost('dime-cash-usd'), amount: '0.15', label: 'Commission' }],
    }
    const legs = buildLegs(draft, sampleHoldings, pricing).legs
    const rows = legs.map((leg, index) => ({ ...leg, id: `r${index}`, groupId: 'g1', type: leg.direction === 'ADD' ? 'income' : 'expense', amount: leg.qty * leg.unitPrice, transactionNumber: null, dateInferred: false, createdAt: '', updatedAt: '' })) as Transaction[]
    const group = groupLegs(toLegs(rows))[0]
    const again = draftFromGroup(group, ctx)
    expect(again.mode).toBe('move')
    expect(again.toQtyTouched).toBe(true)
    expect(again.costs.map(cost => [cost.amount, cost.label, cost.category])).toEqual([['0.15', 'Commission', 'Fees']])
    expect(buildLegs(again, sampleHoldings, pricing).legs).toEqual(legs)
  })

  it('keeps manually entered quantities and the derived rate when editing a cross-currency move', () => {
    const draft: LedgerDraft = {
      ...base(), mode: 'move', toQtyTouched: true,
      from: { accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: '10000', price: '1' },
      to: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '295.51', price: '1' },
    }
    const legs = buildLegs(draft, sampleHoldings, pricing).legs
    const rows = legs.map((leg, index) => ({ ...leg, id: `fx${index}`, groupId: 'fx-group', type: leg.direction === 'ADD' ? 'income' : 'expense', amount: leg.qty * leg.unitPrice, transactionNumber: null, dateInferred: false, createdAt: '', updatedAt: '' })) as Transaction[]
    const group = groupLegs(toLegs(rows))[0]
    const again = draftFromGroup(group, ctx)
    expect(again.from.qty).toBe('10000')
    expect(again.to.qty).toBe('295.51')
    expect(again.toQtyTouched).toBe(true)
    expect(buildLegs(again, sampleHoldings, pricing).legs).toEqual(legs)
  })
})

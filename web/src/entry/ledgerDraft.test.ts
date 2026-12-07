import { describe, expect, it } from 'vitest'
import { toLegs, groupLegs, type Pricing } from '../ledger/engine'
import { sampleAccounts, sampleHoldings, samplePrices } from '../ledger/sampleData'
import { buildLegs, draftFromGroup, isValidAmountInput, linkToAmount, linkToPrice, newCost, newDraft, priceKind, validateDraft, type DraftContext, type LedgerDraft } from './ledgerDraft'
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

  it('starts as a Remove from the selected account with empty amounts', () => {
    const draft = base()
    expect(draft.mode).toBe('remove')
    expect(draft.from).toEqual({ accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: '', price: '1' })
    expect(validateDraft(draft, sampleHoldings, new Date('2026-12-05T11:00:00')).fromQty).toBeTruthy()
  })

  it('saves a Remove with no category as one uncategorised leg', () => {
    const legs = buildLegs({ ...base(), from: { ...base().from, qty: '250' } }, sampleHoldings, pricing)
    expect(legs).toHaveLength(1)
    expect(legs[0]).toMatchObject({ direction: 'REMOVE', accountId: 'kbank', qty: 250, unitPrice: 1, priceCurrency: 'THB', category: null })
  })

  it('fills the USD amount from the rate when moving KBank → Dime', () => {
    let draft: LedgerDraft = { ...base(), mode: 'move', from: { ...base().from, qty: '3420' }, to: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '', price: '34.2' } }
    draft = linkToAmount(draft, sampleHoldings, pricing)
    expect(draft.to.qty).toBe('100')
    const legs = buildLegs(draft, sampleHoldings, pricing)
    expect(legs.map(leg => [leg.direction, leg.holdingId, leg.qty, leg.unitPrice, leg.priceCurrency])).toEqual([
      ['REMOVE', 'kbank-cash-thb', 3420, 1, 'THB'],
      ['ADD', 'dime-cash-usd', 100, 34.2, 'THB'],
    ])
  })

  it('works out the rate when the USD amount is typed', () => {
    const draft: LedgerDraft = { ...base(), mode: 'move', from: { ...base().from, qty: '3500' }, to: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '100', price: '34.2' } }
    expect(linkToPrice(draft, sampleHoldings, pricing).to.price).toBe('35')
  })

  it('saves a buy with an additional cost as three legs', () => {
    const draft: LedgerDraft = {
      ...base(), mode: 'move',
      from: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '100', price: '34.2' },
      to: { accountId: 'dime', holdingId: 'dime-nvda', qty: '0.5', price: '200' },
      costs: [{ ...newCost('dime-cash-usd'), amount: '0.15', label: 'Commission' }],
    }
    const legs = buildLegs(draft, sampleHoldings, pricing)
    expect(legs.map(leg => [leg.direction, leg.holdingId, leg.qty, leg.unitPrice, leg.priceCurrency, leg.category, leg.destination])).toEqual([
      ['REMOVE', 'dime-cash-usd', 100, 34.2, 'THB', null, null],
      ['ADD', 'dime-nvda', 0.5, 200, 'USD', null, null],
      ['REMOVE', 'dime-cash-usd', 0.15, 34.2, 'THB', 'Fees', 'cost:Commission'],
    ])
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
      from: { accountId: 'dime', holdingId: 'dime-cash-usd', qty: '100', price: '34.2' },
      to: { accountId: 'dime', holdingId: 'dime-nvda', qty: '0.5', price: '200' },
      costs: [{ ...newCost('dime-cash-usd'), amount: '0.15', label: 'Commission' }],
    }
    const legs = buildLegs(draft, sampleHoldings, pricing)
    const rows = legs.map((leg, index) => ({ ...leg, id: `r${index}`, groupId: 'g1', type: leg.direction === 'ADD' ? 'income' : 'expense', amount: leg.qty * leg.unitPrice, transactionNumber: null, dateInferred: false, createdAt: '', updatedAt: '' })) as Transaction[]
    const group = groupLegs(toLegs(rows))[0]
    const again = draftFromGroup(group, ctx)
    expect(again.mode).toBe('move')
    expect(again.costs.map(cost => [cost.amount, cost.label, cost.category])).toEqual([['0.15', 'Commission', 'Fees']])
    expect(buildLegs(again, sampleHoldings, pricing)).toEqual(legs)
  })
})

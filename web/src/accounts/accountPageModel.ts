import type { Account, Holding } from '../bridge/types'
import { marketThb, quantitiesAt, quoteAt, valueAt, type Pricing } from '../ledger/engine'

export function accountPageValues(account: Account, date: string, pricing: Pricing) {
  const quantities = quantitiesAt(date, pricing.legs)
  const holdings = pricing.holdings
    .filter(holding => holding.accountId === account.accountId)
    .map(holding => {
      const qty = quantities[holding.holdingId] ?? 0
      const quote = quoteAt(holding.holdingId, date, pricing)
      const currency = quote?.currency ?? holding.priceCurrency.toUpperCase()
      const value = quote ? qty * quote.price : 0
      return { holding, qty, quote, currency, value, valueThb: marketThb(holding.holdingId, qty, date, pricing) }
    })
  return { totalThb: valueAt(account.accountId, date, pricing), holdings }
}

export function archivedHoldingVisible(holding: Holding, showArchived: boolean) {
  return showArchived || !holding.archived
}

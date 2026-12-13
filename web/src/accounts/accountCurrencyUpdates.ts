import type { Holding } from '../bridge/types'

export const defaultTrackProfit = (unit: string, priceCurrency: string, accountCurrency = 'THB') => !(unit.trim() === '' && priceCurrency.toUpperCase() === accountCurrency.toUpperCase())

export interface HoldingCurrencyUpdate { holdingId: string; holding: Pick<Holding, 'priceCurrency'> & Partial<Pick<Holding, 'trackProfit'>> }

/** Plans currency changes for holdings that followed their account's previous currency. */
export function planAccountCurrencyUpdate(accountId: string, holdings: Holding[], oldCurrency: string, currency: string): HoldingCurrencyUpdate[] {
  const previousPriceCurrency = oldCurrency.toUpperCase()
  const priceCurrency = currency.toUpperCase()
  return holdings
    .filter(holding => holding.accountId === accountId && holding.priceCurrency.toUpperCase() === previousPriceCurrency)
    .map(holding => ({
      holdingId: holding.holdingId,
      holding: {
        priceCurrency,
        ...(holding.unit === '' ? { trackProfit: defaultTrackProfit('', priceCurrency, currency) } : {}),
      },
    }))
}

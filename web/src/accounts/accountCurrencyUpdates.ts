import type { Holding } from '../bridge/types'

export const defaultTrackProfit = (assetClass: string, priceCurrency: string) => !(assetClass === 'cash' && priceCurrency.toUpperCase() === 'THB')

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
        ...(holding.assetClass === 'cash' ? { trackProfit: defaultTrackProfit('cash', priceCurrency) } : {}),
      },
    }))
}

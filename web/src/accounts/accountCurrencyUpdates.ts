import type { Holding } from '../bridge/types'

export const defaultTrackProfit = (assetClass: string, priceCurrency: string) => !(assetClass === 'cash' && priceCurrency.toUpperCase() === 'THB')

export interface HoldingCurrencyUpdate { holdingId: string; holding: Pick<Holding, 'priceCurrency'> & Partial<Pick<Holding, 'trackProfit'>> }

/** Plans currency changes for all holdings owned by an account. */
export function planAccountCurrencyUpdate(accountId: string, holdings: Holding[], currency: string): HoldingCurrencyUpdate[] {
  const priceCurrency = currency.toUpperCase()
  return holdings
    .filter(holding => holding.accountId === accountId)
    .map(holding => ({
      holdingId: holding.holdingId,
      holding: {
        priceCurrency,
        ...(holding.assetClass === 'cash' ? { trackProfit: defaultTrackProfit('cash', priceCurrency) } : {}),
      },
    }))
}

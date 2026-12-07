import type { Account, Holding } from '../bridge/types'
import bridge from '../bridge/client'

export const defaultTrackProfit = (assetClass: string, priceCurrency: string) => !(assetClass === 'cash' && priceCurrency.toUpperCase() === 'THB')

export interface NewAccount { name: string; baseCurrency: string; inDefaultBoundary: boolean }


/** Creates an account and its cash holding in the account's currency. */
export async function createAccountWithCash(input: NewAccount, accounts: Account[]): Promise<{ account: Account; holding: Holding }> {
  const order = accounts.reduce((max, account) => Math.max(max, account.order), 0) + 1
  const account = await bridge.request('accounts.create', { account: { name: input.name.trim(), baseCurrency: input.baseCurrency, inDefaultBoundary: input.inDefaultBoundary, order, archived: false } })
  const currency = input.baseCurrency.toUpperCase()
  const holding = await bridge.request('holdings.create', { holding: {
    holdingId: `${account.accountId}-cash-${currency.toLowerCase()}`, accountId: account.accountId, symbol: currency, name: currency === 'THB' ? 'Cash' : `${currency} cash`,
    unit: '', priceCurrency: currency, assetClass: 'cash', archived: false, trackProfit: defaultTrackProfit('cash', currency),
  } })
  return { account, holding }
}

export type HoldingInput = Omit<Holding, 'holdingId'>

export function holdingIdFor(input: HoldingInput, holdings: Holding[]): string {
  const base = `${input.accountId ?? 'x'}-${input.symbol.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'holding'}`
  let id = base
  for (let suffix = 2; holdings.some(holding => holding.holdingId === id); suffix++) id = `${base}-${suffix}`
  return id
}

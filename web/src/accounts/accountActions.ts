import type { Account, Holding } from '../bridge/types'
import bridge from '../bridge/client'
export { defaultTrackProfit } from './accountCurrencyUpdates'

export interface NewAccount { name: string; baseCurrency: string; inDefaultBoundary: boolean }


/** Creates an account without adding any holdings. */
export async function createAccount(input: NewAccount, accounts: Account[]): Promise<Account> {
  const order = accounts.reduce((max, account) => Math.max(max, account.order), 0) + 1
  return bridge.request('accounts.create', { account: { name: input.name.trim(), baseCurrency: input.baseCurrency, inDefaultBoundary: input.inDefaultBoundary, order, archived: false } })
}

export type HoldingInput = Omit<Holding, 'holdingId'>

export function holdingIdFor(input: HoldingInput, holdings: Holding[]): string {
  const base = `${input.accountId ?? 'x'}-${input.symbol.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'holding'}`
  let id = base
  for (let suffix = 2; holdings.some(holding => holding.holdingId === id); suffix++) id = `${base}-${suffix}`
  return id
}

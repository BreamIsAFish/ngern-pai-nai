import type { Account, Holding } from '../bridge/types'

interface Props {
  accounts: Account[]
  holdings: Holding[]
  accountId: string
  holdingId: string
  onAccountChange(value: string): void
  onHoldingChange(value: string): void
  onCreateAccount(): void
  onCreateHolding(accountId: string): void
}

export default function AccountHoldingSelect({ accounts, holdings, accountId, holdingId, onAccountChange, onHoldingChange, onCreateAccount, onCreateHolding }: Props) {
  const activeAccounts = accounts.filter(account => !account.archived).sort((a, b) => a.order - b.order)
  const activeHoldings = holdings.filter(holding => holding.accountId === accountId && !holding.archived)
  if (!activeAccounts.length) return <section className="form-card upload-destination"><p>Create an account before saving transactions.</p><button className="button button-primary" onClick={onCreateAccount} type="button">Create account</button></section>
  return <section className="form-card upload-destination">
    <h2>Save to</h2>
    <label>Account<select aria-label="Save to account" value={accountId} onChange={event => onAccountChange(event.target.value)}><option value="">Choose an account</option>{activeAccounts.map(account => <option key={account.accountId} value={account.accountId}>{account.name}</option>)}</select></label>
    {accountId && (activeHoldings.length
      ? <label>Holding<select aria-label="Save to holding" value={holdingId} onChange={event => onHoldingChange(event.target.value)}><option value="">Choose a holding</option>{activeHoldings.map(holding => <option key={holding.holdingId} value={holding.holdingId}>{holding.name} · {holding.priceCurrency}</option>)}</select></label>
      : <><p>This account has no active holdings.</p><button className="button button-primary" onClick={() => onCreateHolding(accountId)} type="button">Create holding</button></>)}
  </section>
}

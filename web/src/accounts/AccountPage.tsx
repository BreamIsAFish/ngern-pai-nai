import { useMemo, useState } from 'react'
import type { Account } from '../bridge/types'
import type { Pricing } from '../ledger/engine'
import { money, quantity, shortDate, thb } from '../ledger/format'
import Icon from '../ui/Icon'
import { accountPageValues, archivedHoldingVisible } from './accountPageModel'

interface Props { account?: Account; date: string; pricing: Pricing; onBack(): void }

/** Read only account balance and holding values. */
export default function AccountPage({ account, date, pricing, onBack }: Props) {
  const [showArchived, setShowArchived] = useState(false)
  const values = useMemo(() => account ? accountPageValues(account, date, pricing) : undefined, [account, date, pricing])
  const holdings = values?.holdings.filter(item => archivedHoldingVisible(item.holding, showArchived)) ?? []

  return <main className="account-detail-page">
    <header className="page-header">
      <button aria-label="Back" className="icon-button" onClick={onBack} type="button"><Icon name="back" size={22} /></button>
      <h1>{account?.name ?? 'Account'}</h1>
      <span />
    </header>
    <section className="account-detail-total"><small>Total value</small><strong>{thb(values?.totalThb ?? 0)}</strong></section>
    {account && values?.holdings.some(item => item.holding.archived) && <label className="switch-row account-archived-toggle">
      <span><strong>Show archived</strong></span>
      <input aria-label="Show archived" checked={showArchived} onChange={event => setShowArchived(event.target.checked)} role="switch" type="checkbox" />
    </label>}
    {!holdings.length
      ? <p className="account-detail-empty">{account ? 'No holdings in this account.' : 'This account is no longer available.'}</p>
      : <section aria-label="Holdings" className="account-detail-holdings">{holdings.map(item => <div className={`account-detail-row${item.holding.archived ? ' archived' : ''}`} key={item.holding.holdingId}>
        <span className="account-detail-copy"><strong>{item.holding.name}</strong><small>{quantity(item.qty)} {item.holding.unit || item.holding.priceCurrency.toUpperCase()}</small></span>
        <span className="account-detail-values">
          <b>{money(item.value, item.currency)}</b>
          <small>{item.quote ? `${money(item.quote.price, item.quote.currency)} · ${shortDate(item.quote.date)}` : 'No price yet'}</small>
          <small>{thb(item.valueThb)}</small>
        </span>
      </div>)}</section>}
  </main>
}

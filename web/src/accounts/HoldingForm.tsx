import { useState } from 'react'
import type { Account, Holding } from '../bridge/types'
import Sheet from '../ui/Sheet'
import { defaultTrackProfit, type HoldingInput } from './accountActions'

const assetClasses = [
  ['cash', 'Cash'], ['us_stock', 'US stock'], ['th_stock', 'Thai stock'], ['us_fund', 'US fund'], ['th_fund', 'Thai fund'],
  ['th_bond', 'Bond'], ['gold', 'Gold'], ['crypto', 'Crypto'], ['other', 'Other'],
] as const

export const assetClassLabel = (value: string) => assetClasses.find(([key]) => key === value)?.[1] ?? value

interface Props {
  accounts: Account[]
  holding?: Holding
  accountId?: string
  busy?: boolean
  level?: 1 | 2
  onClose(): void
  onSave(input: HoldingInput): void
  onArchive?(archived: boolean): void
  deleteBlockedCount?: number
  transactionLegCount?: number
  onDelete?(): void
}

/** Add or edit a holding's name, unit, and profit tracking. */
export default function HoldingForm({ accounts, holding, accountId, busy, level = 1, onClose, onSave, onArchive, deleteBlockedCount = 0, transactionLegCount = 0, onDelete }: Props) {
  const active = accounts.filter(account => !account.archived || account.accountId === holding?.accountId)
  const [account, setAccount] = useState(holding?.accountId ?? accountId ?? active[0]?.accountId ?? '')
  const [name, setName] = useState(holding?.name ?? '')
  const [unit, setUnit] = useState(holding?.unit ?? '')
  const [currency, setCurrency] = useState(holding?.priceCurrency ?? accounts.find(item => item.accountId === account)?.baseCurrency ?? 'THB')
  const [currencyChosen, setCurrencyChosen] = useState(Boolean(holding))
  const [track, setTrack] = useState(holding?.trackProfit ?? defaultTrackProfit('', currency))
  const [submitted, setSubmitted] = useState(false)
  const errors = { name: name.trim() ? '' : 'Enter a name', account: account ? '' : 'Choose an account' }
  const save = () => {
    setSubmitted(true)
    const trimmedName = name.trim()
    if (errors.name || errors.account) return
    onSave({
      accountId: holding?.accountId ?? account,
      symbol: holding ? (holding.symbol === holding.name ? trimmedName : holding.symbol) : trimmedName,
      name: trimmedName,
      unit: unit.trim(),
      priceCurrency: currency,
      assetClass: holding?.assetClass ?? '',
      archived: holding?.archived ?? false,
      trackProfit: track,
    })
  }
  return <Sheet level={level} title={holding ? 'Edit holding' : 'New holding'} onClose={onClose} footer={<button className="primary-action wide" disabled={busy} onClick={save} type="button">{busy ? 'Saving…' : 'Save holding'}</button>}>
    <div className="form-card">
      {!holding && <label className="field"><span>Account</span><select aria-invalid={submitted && Boolean(errors.account)} aria-label="Holding account" value={account} onChange={event => { const nextAccount = event.target.value; setAccount(nextAccount); if (!currencyChosen) setCurrency(accounts.find(item => item.accountId === nextAccount)?.baseCurrency ?? 'THB') }}>{active.map(item => <option key={item.accountId} value={item.accountId}>{item.name}</option>)}</select></label>}
      {submitted && errors.account && <em className="field-error">{errors.account}</em>}
      <label className="field"><span>Name</span><input aria-invalid={submitted && Boolean(errors.name)} aria-label="Name" placeholder="Enter a name" value={name} onChange={event => setName(event.target.value)} /></label>
      {submitted && errors.name && <em className="field-error">{errors.name}</em>}
      <label className="field"><span>Unit</span><input aria-label="Unit" placeholder="share, baht-weight…" value={unit} onChange={event => setUnit(event.target.value)} /></label>
      <label className="field"><span>Priced in</span><select aria-label="Price currency" disabled={Boolean(holding && transactionLegCount > 0)} value={currency} onChange={event => { setCurrency(event.target.value); setCurrencyChosen(true) }}><option value="THB">THB ฿</option><option value="USD">USD $</option></select></label>
      {holding && transactionLegCount > 0 && <p className="form-hint">Currency can't change after the holding has transactions.</p>}
    </div>
    <label className="switch-row form-card">
      <span><strong>Track profit</strong><small>Show cost, gain and loss for this holding in Profit</small></span>
      <input aria-label="Track profit" checked={track} onChange={event => setTrack(event.target.checked)} role="switch" type="checkbox" />
    </label>
    {holding && onArchive && <button className="ghost-action wide" disabled={busy} onClick={() => onArchive(!holding.archived)} type="button">{holding.archived ? 'Restore holding' : 'Archive holding'}</button>}
    {holding && deleteBlockedCount > 0 && <p className="form-hint">Has {deleteBlockedCount} transactions — archive it to hide it and keep history</p>}
    {holding && deleteBlockedCount === 0 && onDelete && <button className="danger-action wide" disabled={busy} onClick={onDelete} type="button">Delete holding</button>}
  </Sheet>
}

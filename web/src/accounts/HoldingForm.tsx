import { useState } from 'react'
import type { Account, Holding } from '../bridge/types'
import Sheet from '../ui/Sheet'
import { defaultTrackProfit, type HoldingInput } from './accountActions'

export const assetClasses = [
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
  onDelete?(): void
}

/** Add or edit one holding: what it is, how it is priced, and whether its profit is tracked. */
export default function HoldingForm({ accounts, holding, accountId, busy, level = 1, onClose, onSave, onArchive, deleteBlockedCount = 0, onDelete }: Props) {
  const active = accounts.filter(account => !account.archived || account.accountId === holding?.accountId)
  const [account, setAccount] = useState(holding?.accountId ?? accountId ?? active[0]?.accountId ?? '')
  const [symbol, setSymbol] = useState(holding?.symbol ?? '')
  const [name, setName] = useState(holding?.name ?? '')
  const [unit, setUnit] = useState(holding?.unit ?? '')
  const [assetClass, setAssetClass] = useState(holding?.assetClass ?? 'us_stock')
  const [currency, setCurrency] = useState(holding?.priceCurrency ?? accounts.find(item => item.accountId === account)?.baseCurrency ?? 'THB')
  const [track, setTrack] = useState(holding?.trackProfit ?? defaultTrackProfit(assetClass, currency))
  const [trackTouched, setTrackTouched] = useState(Boolean(holding))
  const [submitted, setSubmitted] = useState(false)
  const errors = { symbol: symbol.trim() ? '' : 'Enter a symbol', account: account ? '' : 'Choose an account' }
  const update = (nextClass: string, nextCurrency: string) => {
    setAssetClass(nextClass); setCurrency(nextCurrency)
    if (!trackTouched) setTrack(defaultTrackProfit(nextClass, nextCurrency))
  }
  const save = () => {
    setSubmitted(true)
    if (errors.symbol || errors.account) return
    onSave({ accountId: account, symbol: symbol.trim().toUpperCase(), name: name.trim() || symbol.trim().toUpperCase(), unit: unit.trim(), priceCurrency: currency, assetClass, archived: holding?.archived ?? false, trackProfit: track })
  }
  return <Sheet level={level} title={holding ? 'Edit holding' : 'New holding'} onClose={onClose} footer={<button className="primary-action wide" disabled={busy} onClick={save} type="button">{busy ? 'Saving…' : 'Save holding'}</button>}>
    <div className="form-card">
      <label className="field"><span>Account</span><select aria-label="Holding account" disabled={Boolean(holding)} value={account} onChange={event => setAccount(event.target.value)}>{active.map(item => <option key={item.accountId} value={item.accountId}>{item.name}</option>)}</select></label>
      <label className="field"><span>Symbol</span><input aria-invalid={submitted && Boolean(errors.symbol)} aria-label="Symbol" autoCapitalize="characters" placeholder="NVDA" value={symbol} onChange={event => setSymbol(event.target.value.toUpperCase())} /></label>
      {submitted && errors.symbol && <em className="field-error">{errors.symbol}</em>}
      <label className="field"><span>Name</span><input aria-label="Name" placeholder="NVIDIA" value={name} onChange={event => setName(event.target.value)} /></label>
      <label className="field"><span>Unit</span><input aria-label="Unit" placeholder="share, baht-weight…" value={unit} onChange={event => setUnit(event.target.value)} /></label>
      <label className="field"><span>Type</span><select aria-label="Asset class" value={assetClass} onChange={event => update(event.target.value, currency)}>{assetClasses.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="field"><span>Priced in</span><select aria-label="Price currency" value={currency} onChange={event => update(assetClass, event.target.value)}><option value="THB">THB ฿</option><option value="USD">USD $</option></select></label>
    </div>
    <label className="switch-row form-card">
      <span><strong>Track profit</strong><small>Show cost, gain and loss for this holding in Profit</small></span>
      <input aria-label="Track profit" checked={track} onChange={event => { setTrack(event.target.checked); setTrackTouched(true) }} role="switch" type="checkbox" />
    </label>
    {holding && onArchive && <button className="ghost-action wide" disabled={busy} onClick={() => onArchive(!holding.archived)} type="button">{holding.archived ? 'Restore holding' : 'Archive holding'}</button>}
    {holding && deleteBlockedCount > 0 && <p className="form-hint">Has {deleteBlockedCount} transactions — archive it to hide it and keep history</p>}
    {holding && deleteBlockedCount === 0 && onDelete && <button className="danger-action wide" disabled={busy} onClick={onDelete} type="button">Delete holding</button>}
  </Sheet>
}

import { useState } from 'react'
import type { Account } from '../bridge/types'
import Sheet from '../ui/Sheet'
import type { NewAccount } from './accountActions'

interface Props {
  account?: Account
  busy?: boolean
  onClose(): void
  onSave(input: NewAccount): void
  onArchive?(archived: boolean): void
  deleteBlockedCount?: number
  onDelete?(): void
}

/** Add or edit an account. A new account gets a cash holding in its currency. */
export default function AccountForm({ account, busy, onClose, onSave, onArchive, deleteBlockedCount = 0, onDelete }: Props) {
  const [name, setName] = useState(account?.name ?? '')
  const [currency, setCurrency] = useState(account?.baseCurrency ?? 'THB')
  const [boundary, setBoundary] = useState(account?.inDefaultBoundary ?? true)
  const [submitted, setSubmitted] = useState(false)
  const error = name.trim() ? '' : 'Enter a name'
  const save = () => { setSubmitted(true); if (!error) onSave({ name, baseCurrency: currency, inDefaultBoundary: boundary }) }
  return <Sheet title={account ? 'Edit account' : 'New account'} onClose={onClose} footer={<button className="primary-action wide" disabled={busy} onClick={save} type="button">{busy ? 'Saving…' : account ? 'Save account' : 'Add account'}</button>}>
    <div className="form-card">
      <label className="field"><span>Name</span><input aria-invalid={submitted && Boolean(error)} aria-label="Account name" autoFocus={!account} placeholder="KBank, Dime, Wallet…" value={name} onChange={event => setName(event.target.value)} /></label>
      {submitted && error && <em className="field-error">{error}</em>}
      <label className="field"><span>Currency</span><select aria-label="Account currency" disabled={Boolean(account && deleteBlockedCount > 0)} value={currency} onChange={event => setCurrency(event.target.value)}><option value="THB">THB ฿</option><option value="USD">USD $</option></select></label>
    </div>
    <label className="switch-row form-card">
      <span><strong>Count in spending</strong><small>Money leaving this account counts as spending in Summary. Turn off for investment accounts.</small></span>
      <input aria-label="Count in spending" checked={boundary} onChange={event => setBoundary(event.target.checked)} role="switch" type="checkbox" />
    </label>
    {!account && <p className="form-hint">A {currency} cash holding is added to the account.</p>}
    {account && deleteBlockedCount > 0 && <p className="form-hint">Currency can't change after the account has transactions.</p>}
    {account && onArchive && <button className="ghost-action wide" disabled={busy} onClick={() => onArchive(!account.archived)} type="button">{account.archived ? 'Restore account' : 'Archive account'}</button>}
    {account && deleteBlockedCount > 0 && <p className="form-hint">Has {deleteBlockedCount} transactions — archive it to hide it and keep history</p>}
    {account && deleteBlockedCount === 0 && onDelete && <button className="danger-action wide" disabled={busy} onClick={onDelete} type="button">Delete account</button>}
  </Sheet>
}

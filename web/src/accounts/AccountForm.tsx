import { useState } from 'react'
import type { Account, Holding } from '../bridge/types'
import Sheet, { ConfirmDialog } from '../ui/Sheet'
import type { HoldingInput, NewAccount } from './accountActions'
import { accountDisposition } from './accountDisposition'
import HoldingForm from './HoldingForm'

interface Props {
  account?: Account
  busy?: boolean
  onClose(): void
  onSave(input: NewAccount): void
  onArchive?(archived: boolean): void
  deleteBlockedCount?: number
  onDelete?(): void
  holdings?: Holding[]
  accounts?: Account[]
  holdingBusy?: boolean
  holdingTrackOverride?: Record<string, boolean>
  holdingLegCount?(holding: Holding): number
  onSaveHolding?(input: HoldingInput, holding: Holding | undefined, afterSuccess: () => void): void
  onArchiveHolding?(holding: Holding, archived: boolean, afterSuccess: () => void): void
  onToggleHoldingTrack?(holding: Holding, trackProfit: boolean): void
  onDeleteHolding?(holding: Holding, afterSuccess: () => void): void
}

/** Add or edit an account. */
export default function AccountForm({ account, busy, onClose, onSave, onArchive, deleteBlockedCount = 0, onDelete, holdings = [], accounts = [], holdingBusy, holdingTrackOverride = {}, holdingLegCount = () => 0, onSaveHolding, onArchiveHolding, onToggleHoldingTrack, onDeleteHolding }: Props) {
  const [name, setName] = useState(account?.name ?? '')
  const [currency, setCurrency] = useState(account?.baseCurrency ?? 'THB')
  const [boundary, setBoundary] = useState(account?.inDefaultBoundary ?? true)
  const [submitted, setSubmitted] = useState(false)
  const [holdingEditor, setHoldingEditor] = useState<Holding | null | undefined>(undefined)
  const [deleteHolding, setDeleteHolding] = useState<Holding>()
  const accountHoldings = holdings.filter(item => item.accountId === account?.accountId).sort((a, b) => Number(a.archived) - Number(b.archived))
  const disposition = account ? accountDisposition(deleteBlockedCount, account.archived) : undefined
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
    {account && deleteBlockedCount > 0 && <p className="form-hint">Currency can't change after the account has transactions.</p>}
    {account && disposition === 'restore' && onArchive && <button className="ghost-action wide" disabled={busy} onClick={() => onArchive(false)} type="button">Restore account</button>}
    {account && disposition === 'archive' && onArchive && <button className="ghost-action wide" disabled={busy} onClick={() => onArchive(true)} type="button">Archive account</button>}
    {account && disposition === 'archive' && <p className="form-hint">Has {deleteBlockedCount} transactions — archive it to hide it and keep history</p>}
    {account && disposition === 'delete' && onDelete && <button className="danger-outline wide" disabled={busy} onClick={onDelete} type="button">Delete account</button>}
    {account && <section aria-label="Holdings" className="manager-card account-holdings">
      <h3>Holdings</h3>
      <ul className="manager-holdings">
        {accountHoldings.map(holding => <li className={holding.archived ? 'archived' : ''} key={holding.holdingId}>
          <button className="manager-holding" onClick={() => setHoldingEditor(holding)} type="button">
            <strong>{holding.name}</strong>
            <small>{[holding.unit || null, holding.priceCurrency, holding.archived ? 'archived' : null].filter(Boolean).join(' · ')}</small>
          </button>
          <label className="mini-switch"><span>Profit</span><input aria-label={`Track profit for ${holding.name}`} checked={holdingTrackOverride[holding.holdingId] ?? holding.trackProfit} disabled={holdingBusy} onChange={event => onToggleHoldingTrack?.(holding, event.target.checked)} role="switch" type="checkbox" /></label>
        </li>)}
      </ul>
      {!account.archived && <button className="text-action" disabled={holdingBusy} onClick={() => setHoldingEditor(null)} type="button">+ Add holding</button>}
    </section>}
    {account && holdingEditor !== undefined && <HoldingForm accounts={accounts} accountId={account.accountId} busy={holdingBusy} deleteBlockedCount={holdingEditor ? holdingLegCount(holdingEditor) : 0} transactionLegCount={holdingEditor ? holdingLegCount(holdingEditor) : 0} holding={holdingEditor ?? undefined} level={2} lockAccount onClose={() => setHoldingEditor(undefined)} onDelete={holdingEditor ? () => setDeleteHolding(holdingEditor) : undefined} onSave={input => onSaveHolding?.(input, holdingEditor ?? undefined, () => setHoldingEditor(undefined))} onArchive={holdingEditor ? archived => onArchiveHolding?.(holdingEditor, archived, () => setHoldingEditor(undefined)) : undefined} />}
    {deleteHolding && <ConfirmDialog busy={holdingBusy} danger confirmLabel="Delete" message="This removes the holding." title={`Delete ${deleteHolding.name}? This can't be undone.`} onCancel={() => setDeleteHolding(undefined)} onConfirm={() => onDeleteHolding?.(deleteHolding, () => { setDeleteHolding(undefined); setHoldingEditor(undefined) })} />}
  </Sheet>
}

import { useEffect, useRef, useState } from 'react'
import bridge from '../bridge/client'
import type { Account, Holding } from '../bridge/types'
import type { ReportError } from '../ui/errorDetails'
import Icon from '../ui/Icon'
import AccountForm from './AccountForm'
import HoldingForm from './HoldingForm'
import { createAccount, holdingIdFor, type HoldingInput, type NewAccount } from './accountActions'
import { planAccountCurrencyUpdate } from './accountCurrencyUpdates'
import reorderAccountIds from './reorderAccountIds'
import type { LedgerGroup } from '../ledger/engine'
import { ConfirmDialog } from '../ui/Sheet'

interface Props {
  accounts: Account[]
  holdings: Holding[]
  groups: LedgerGroup[]
  readOnly?: boolean
  initialEditAccountId?: string
  onBack(): void
  onChanged(): Promise<void> | void
  onError: ReportError
  onNotice(message: string): void
}

type Editing = { kind: 'account'; account?: Account } | { kind: 'holding'; holding?: Holding; accountId?: string }
type DeleteTarget = { kind: 'account'; id: string; name: string } | { kind: 'holding'; id: string; name: string }

/** Settings → Accounts & holdings. Everything is edited in in-app sheets. */
export default function AccountsManager({ accounts, holdings, groups, readOnly, initialEditAccountId, onBack, onChanged, onError, onNotice }: Props) {
  const [editing, setEditing] = useState<Editing | undefined>(() => {
    const account = accounts.find(item => item.accountId === initialEditAccountId)
    return account ? { kind: 'account', account } : undefined
  })
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>()
  const [busy, setBusy] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [trackOverride, setTrackOverride] = useState<Record<string, boolean>>({})
  const [optimisticOrder, setOptimisticOrder] = useState<string[]>()
  const reorderTimer = useRef<number | undefined>(undefined)
  const pendingOrder = useRef<string[] | undefined>(undefined)
  const ordered = [...accounts].sort((a, b) => a.order - b.order)
  const displayed = optimisticOrder ? [...accounts].sort((a, b) => optimisticOrder.indexOf(a.accountId) - optimisticOrder.indexOf(b.accountId)) : ordered
  const visible = displayed.filter(account => showArchived || !account.archived)
  const activeAccounts = (optimisticOrder ? displayed : ordered).filter(item => !item.archived)
  const archivedCount = accounts.filter(account => account.archived).length
  const legs = groups.flatMap(group => group.legs)
  const holdingLegCount = (holding: Holding) => legs.filter(leg => leg.holdingId === holding.holdingId).length
  const accountLegCount = (account: Account) => {
    const holdingIds = new Set(holdings.filter(holding => holding.accountId === account.accountId).map(holding => holding.holdingId))
    return legs.filter(leg => leg.accountId === account.accountId || holdingIds.has(leg.holdingId)).length
  }

  const run = async (work: () => Promise<unknown>, fallback: string, done?: string) => {
    setBusy(true)
    try { await work(); setEditing(undefined); await onChanged(); if (done) onNotice(done) }
    catch (caught) { onError(caught, fallback) }
    finally { setBusy(false) }
  }
  const saveAccount = (input: NewAccount, account?: Account) => run(
    async () => {
      if (!account) return createAccount(input, accounts)
      await bridge.request('accounts.update', { accountId: account.accountId, account: { name: input.name.trim(), baseCurrency: input.baseCurrency, inDefaultBoundary: input.inDefaultBoundary } })
      if (input.baseCurrency.toUpperCase() !== account.baseCurrency.toUpperCase()) {
        const updates = planAccountCurrencyUpdate(account.accountId, holdings, account.baseCurrency, input.baseCurrency)
        for (const update of updates) await bridge.request('holdings.update', update)
      }
    },
    'Could not save the account.', account ? 'Account saved.' : `${input.name.trim()} added.`)
  const saveHolding = (input: HoldingInput, holding?: Holding) => run(
    () => holding
      ? bridge.request('holdings.update', { holdingId: holding.holdingId, holding: input })
      : bridge.request('holdings.create', { holding: { ...input, holdingId: holdingIdFor(input, holdings) } }),
    'Could not save the holding.', holding ? 'Holding saved.' : `${input.name} added.`)
  const move = async (account: Account, delta: -1 | 1) => {
    const current = optimisticOrder
      ? optimisticOrder.map(id => accounts.find(item => item.accountId === id)).filter((item): item is Account => Boolean(item)).map((item, index) => ({ ...item, order: index + 1 }))
      : ordered
    const accountIds = reorderAccountIds(current, account.accountId, delta)
    setOptimisticOrder(accountIds)
    pendingOrder.current = accountIds
    if (reorderTimer.current) window.clearTimeout(reorderTimer.current)
    reorderTimer.current = window.setTimeout(() => {
      const finalOrder = pendingOrder.current
      if (!finalOrder) return
      pendingOrder.current = undefined
      void bridge.request('accounts.reorder', { accountIds: finalOrder })
        .then(async () => { await onChanged(); setOptimisticOrder(undefined); onNotice('Account order saved.') })
        .catch(caught => { setOptimisticOrder(undefined); onError(caught, 'Could not reorder the accounts.') })
    }, 600)
  }

  useEffect(() => () => { if (reorderTimer.current) window.clearTimeout(reorderTimer.current) }, [])
  const toggleTrack = async (holding: Holding, trackProfit: boolean) => {
    // Show the switch change at once; the saved value replaces it after the reload.
    setTrackOverride(current => ({ ...current, [holding.holdingId]: trackProfit }))
    await run(() => bridge.request('holdings.update', { holdingId: holding.holdingId, holding: { trackProfit } }), 'Could not update the holding.', 'Holding updated.')
    setTrackOverride(current => { const next = { ...current }; delete next[holding.holdingId]; return next })
  }
  const remove = () => {
    if (!deleteTarget) return
    const target = deleteTarget
    const work = target.kind === 'account'
      ? () => bridge.request('accounts.delete', { accountId: target.id })
      : () => bridge.request('holdings.delete', { holdingId: target.id })
    void run(work, `Could not delete the ${target.kind}.`, `${target.kind === 'account' ? 'Account' : 'Holding'} deleted.`).then(() => setDeleteTarget(undefined))
  }
  const closeAccountForm = () => initialEditAccountId ? onBack() : setEditing(undefined)

  return <main className="manager-screen">
    <header className="page-header">
      <button aria-label="Back" className="icon-button" onClick={onBack} type="button"><Icon name="back" size={22} /></button>
      <h1>Accounts &amp; holdings</h1>
      <span />
    </header>
    <button className="primary-action wide" disabled={readOnly} onClick={() => setEditing({ kind: 'account' })} type="button">+ Add account</button>
    {visible.map(account => {
      const activeIndex = activeAccounts.findIndex(item => item.accountId === account.accountId)
      const accountHoldings = holdings.filter(holding => holding.accountId === account.accountId && (showArchived || !holding.archived))
      return <section aria-label={account.name} className={`manager-card ${account.archived ? 'archived' : ''}`} key={account.accountId}>
        <div className="manager-account">
          <button className="manager-account-name" disabled={readOnly} onClick={() => setEditing({ kind: 'account', account })} type="button">
            <strong>{account.name}{account.archived ? ' · archived' : ''}</strong>
            <small>{account.baseCurrency} · {account.inDefaultBoundary ? 'Counts in spending' : 'Not in spending'}</small>
          </button>
          {!account.archived && <div className="order-buttons">
            <button aria-label={`Move ${account.name} up`} disabled={readOnly || busy || activeIndex === 0} onClick={() => void move(account, -1)} type="button">↑</button>
            <button aria-label={`Move ${account.name} down`} disabled={readOnly || busy || activeIndex === activeAccounts.length - 1} onClick={() => void move(account, 1)} type="button">↓</button>
          </div>}
        </div>
        <ul className="manager-holdings">
          {accountHoldings.map(holding => <li key={holding.holdingId} className={holding.archived ? 'archived' : ''}>
            <button className="manager-holding" disabled={readOnly} onClick={() => setEditing({ kind: 'holding', holding })} type="button">
              <strong>{holding.name}</strong>
              <small>{[holding.unit || null, holding.priceCurrency, holding.archived ? 'archived' : null].filter(Boolean).join(' · ')}</small>
            </button>
            <label className="mini-switch"><span>Profit</span><input aria-label={`Track profit for ${holding.name}`} checked={trackOverride[holding.holdingId] ?? holding.trackProfit} disabled={readOnly} onChange={event => void toggleTrack(holding, event.target.checked)} role="switch" type="checkbox" /></label>
          </li>)}
        </ul>
        {!account.archived && <button className="text-action" disabled={readOnly} onClick={() => setEditing({ kind: 'holding', accountId: account.accountId })} type="button">+ Add holding</button>}
      </section>
    })}
    {archivedCount > 0 && <button className="text-action" onClick={() => setShowArchived(!showArchived)} type="button">{showArchived ? 'Hide archived' : `Show archived (${archivedCount})`}</button>}
    {editing?.kind === 'account' && <AccountForm account={editing.account} busy={busy} deleteBlockedCount={editing.account ? accountLegCount(editing.account) : 0} onClose={closeAccountForm} onDelete={editing.account ? () => setDeleteTarget({ kind: 'account', id: editing.account!.accountId, name: editing.account!.name }) : undefined} onSave={input => void saveAccount(input, editing.account)} onArchive={editing.account ? archived => void run(() => bridge.request('accounts.update', { accountId: editing.account!.accountId, account: { archived } }), 'Could not update the account.', archived ? 'Account archived.' : 'Account restored.') : undefined} />}
    {editing?.kind === 'holding' && <HoldingForm accounts={accounts} accountId={editing.accountId} busy={busy} deleteBlockedCount={editing.holding ? holdingLegCount(editing.holding) : 0} transactionLegCount={editing.holding ? holdingLegCount(editing.holding) : 0} holding={editing.holding} onClose={() => setEditing(undefined)} onDelete={editing.holding ? () => setDeleteTarget({ kind: 'holding', id: editing.holding!.holdingId, name: editing.holding!.name }) : undefined} onSave={input => void saveHolding(input, editing.holding)} onArchive={editing.holding ? archived => void run(() => bridge.request('holdings.update', { holdingId: editing.holding!.holdingId, holding: { archived } }), 'Could not update the holding.', archived ? 'Holding archived.' : 'Holding restored.') : undefined} />}
    {deleteTarget && <ConfirmDialog busy={busy} danger confirmLabel="Delete" message={deleteTarget.kind === 'account' ? 'This removes the account and its holdings.' : 'This removes the holding.'} title={`Delete ${deleteTarget.name}? This can't be undone.`} onCancel={() => setDeleteTarget(undefined)} onConfirm={remove} />}
  </main>
}

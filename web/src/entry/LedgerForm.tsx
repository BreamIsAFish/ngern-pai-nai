import { useMemo, useState } from 'react'
import bridge from '../bridge/client'
import type { Account, Holding } from '../bridge/types'
import CategoryIcon from '../categories/CategoryIcon'
import type { Category } from '../categories/model'
import HoldingForm from '../accounts/HoldingForm'
import { holdingIdFor, type HoldingInput } from '../accounts/accountActions'
import { ADJUSTMENT, type LedgerGroup, type Pricing } from '../ledger/engine'
import { money, thb } from '../ledger/format'
import type { Tag } from '../tags/model'
import { parseTags, serializeTags, toggleTag } from '../tags/tagList'
import { localDateValue } from '../transactions/time'
import type { ReportError } from '../ui/errorDetails'
import Sheet, { ConfirmDialog } from '../ui/Sheet'
import {
  buildLegs, cashHoldingOf, currencySymbol, defaultPrice, derivedDraftFx, draftFromGroup, draftFx, emptySide, hasErrors, linkToAmount, linkToPrice,
  newCost, newDraft, num, priceKind, sideThb, validateDraft, type CostDraft, type DraftContext, type EntryMode, type LedgerDraft, type SideDraft,
} from './ledgerDraft'

interface Props {
  accounts: Account[]
  holdings: Holding[]
  categories: Category[]
  tags: Tag[]
  pricing: Pricing
  selectedAccount: string
  group?: LedgerGroup
  onClose(): void
  onSaved(message: string, month?: string): Promise<void> | void
  onHoldingCreated(holding: Holding): void
  onError: ReportError
}

const modes: [EntryMode, string][] = [['remove', 'Remove'], ['add', 'Add'], ['move', 'Move']]
const builtIn = (name: string, type: Category['type']): Category => ({ id: `builtin-${type}-${name.toLowerCase()}`, name, type, iconUrl: null, isDefault: true, createdAt: '', updatedAt: '' })

function categoryOptions(mode: EntryMode, categories: Category[]): Category[] {
  const expense = categories.filter(item => item.type === 'expense')
  const income = categories.filter(item => item.type === 'income')
  const withExtra = (items: Category[], extra: Category[]) => [...items, ...extra.filter(item => !items.some(existing => existing.name.toLowerCase() === item.name.toLowerCase()))]
  const list = mode === 'remove' ? withExtra(expense, [builtIn('Fees', 'expense'), builtIn('Tax', 'expense')])
    : mode === 'add' ? withExtra(income, [builtIn('Dividend', 'income'), builtIn('Interest', 'income')])
      : withExtra(expense, income.filter(item => item.name !== 'Other'))
  return withExtra(list, [builtIn(ADJUSTMENT, 'transfer')])
}

/** One form for every entry: take money out, put money in, or move it between holdings. */
export default function LedgerForm({ accounts, holdings, categories, tags, pricing, selectedAccount, group, onClose, onSaved, onHoldingCreated, onError }: Props) {
  const ctx: DraftContext = { accounts, holdings, pricing, selectedAccount }
  const [draft, setDraft] = useState<LedgerDraft>(() => group ? draftFromGroup(group, ctx) : newDraft(ctx))
  const [submitted, setSubmitted] = useState(false)
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [newHoldingFor, setNewHoldingFor] = useState<'from' | 'to'>()
  const [creatingHolding, setCreatingHolding] = useState(false)
  const [allCategories, setAllCategories] = useState(false)
  const errors = validateDraft(draft, holdings)
  const show = (key: string) => submitted || touched[key]
  const touch = (key: string) => () => setTouched(current => ({ ...current, [key]: true }))
  const options = useMemo(() => categoryOptions(draft.mode, categories), [draft.mode, categories])
  const fx = draftFx(draft, holdings, pricing)
  const activeAccounts = accounts.filter(account => !account.archived).sort((a, b) => a.order - b.order)
  const holdingOf = (id: string) => holdings.find(holding => holding.holdingId === id)

  const update = (change: (current: LedgerDraft) => LedgerDraft) => setDraft(current => change(current))
  const relink = (next: LedgerDraft) => linkToPrice(linkToAmount(next, holdings, pricing), holdings, pricing)

  const setMode = (mode: EntryMode) => update(current => {
    if (mode === current.mode) return current
    if (mode === 'add') return { ...current, mode, to: current.mode === 'remove' ? { ...current.from } : current.to, category: '' }
    if (mode === 'remove') return { ...current, mode, from: current.mode === 'add' ? { ...current.to } : current.from, category: '' }
    const from = current.mode === 'add' ? { ...current.to } : current.from
    const other = activeAccounts.find(account => account.accountId !== from.accountId)
    return relink({ ...current, mode, from, to: emptySide(other?.accountId ?? from.accountId, ctx, current.localDate), toQtyTouched: false, toPriceTouched: false })
  })

  const withHolding = (key: 'from' | 'to', side: SideDraft, holdingId: string, accountId = side.accountId): SideDraft => {
    const kind = priceKind(holdingOf(holdingId))
    const wasUnit = priceKind(holdingOf(side.holdingId)) === 'unit'
    const qty = kind === 'unit' ? (side.qty && !wasUnit ? side.qty : side.qty || '1') : wasUnit ? '' : side.qty
    return { accountId, holdingId, qty, price: key === 'to' && draft.toPriceTouched ? side.price : defaultPrice(holdingId, draft.localDate, holdings, pricing) }
  }
  const setSide = (key: 'from' | 'to', change: (side: SideDraft) => SideDraft, link: 'amount' | 'none' = 'amount', markToQtyTouched = false, markToPriceTouched = false) => update(current => {
    const next = { ...current, [key]: change(current[key]), ...(markToQtyTouched ? { toQtyTouched: true } : {}), ...(markToPriceTouched ? { toPriceTouched: true } : {}) }
    if (current.mode !== 'move') return next
    return link === 'amount' ? relink(next) : linkToPrice(next, holdings, pricing)
  })
  const chooseAccount = (key: 'from' | 'to', accountId: string) => setSide(key, side => withHolding(key, side, cashHoldingOf(accountId, holdings)?.holdingId ?? '', accountId))
  const chooseHolding = (key: 'from' | 'to', holdingId: string) => {
    if (holdingId === '__new__') { setNewHoldingFor(key); return }
    setSide(key, side => withHolding(key, side, holdingId))
  }
  const setCost = (key: string, change: Partial<CostDraft>) => update(current => ({ ...current, costs: current.costs.map(cost => cost.key === key ? { ...cost, ...change } : cost) }))
  const payerDefault = () => (draft.mode === 'add' ? draft.to : draft.from).holdingId
  const involvedAccounts = [...new Set((draft.mode === 'move' ? [draft.from, draft.to] : draft.mode === 'remove' ? [draft.from] : [draft.to]).map(side => side.accountId))]
  const payers = holdings.filter(holding => !holding.archived && involvedAccounts.includes(holding.accountId ?? ''))
  const costCategories = [...new Set(['Fees', 'Tax', ...categories.filter(item => item.type === 'expense').map(item => item.name)])]

  const save = async () => {
    setSubmitted(true)
    if (hasErrors(errors)) return
    setSaving(true)
    try {
      const built = buildLegs(draft, holdings, pricing)
      const legs = built.legs as unknown as Record<string, unknown>[]
      if (group) await bridge.request('transactions.updateGroup', { groupId: group.groupId, legs })
      else await bridge.request('transactions.createGroup', { legs })
      if (built.fxPrice) await bridge.request('prices.append', { prices: [built.fxPrice] })
      await onSaved(group ? 'Transaction updated.' : 'Transaction saved.', draft.localDate.slice(0, 7))
    } catch (caught) { onError(caught, 'Could not save the transaction.') }
    finally { setSaving(false) }
  }
  const remove = async () => {
    if (!group) return
    setSaving(true)
    try { await bridge.request('transactions.deleteGroup', { groupId: group.groupId }); setConfirmDelete(false); await onSaved('Transaction deleted.') }
    catch (caught) { setConfirmDelete(false); onError(caught, 'Could not delete the transaction.') }
    finally { setSaving(false) }
  }
  const createHolding = async (input: HoldingInput) => {
    const key = newHoldingFor
    if (!key) return
    setCreatingHolding(true)
    try {
      const holding = await bridge.request('holdings.create', { holding: { ...input, holdingId: holdingIdFor(input, holdings) } })
      onHoldingCreated(holding)
      setNewHoldingFor(undefined)
      setDraft(current => ({ ...current, [key]: { accountId: holding.accountId ?? current[key].accountId, holdingId: holding.holdingId, qty: priceKind(holding) === 'unit' ? '1' : '', price: '' } }))
    } catch (caught) { onError(caught, 'Could not add the holding.') }
    finally { setCreatingHolding(false) }
  }

  const sideFields = (key: 'from' | 'to', title: string) => {
    const side = draft[key]
    const holding = holdingOf(side.holdingId)
    const kind = priceKind(holding)
    const currency = holding?.priceCurrency.toUpperCase() ?? 'THB'
    const qtyError = show(`${key}Qty`) ? errors[`${key}Qty`] : undefined
    const priceError = show(`${key}Price`) ? errors[`${key}Price`] : undefined
    const value = sideThb(side, holdings, fx)
    const accountHoldings = holdings.filter(item => item.accountId === side.accountId && (!item.archived || item.holdingId === side.holdingId))
    return <section className="side-card" role="group" aria-label={title}>
      <h3 className="side-title">{title}</h3>
      <div className="side-pickers">
        <label className="field"><span>Account</span><select aria-label={`${title} account`} value={side.accountId} onChange={event => chooseAccount(key, event.target.value)}>{activeAccounts.map(account => <option key={account.accountId} value={account.accountId}>{account.name}</option>)}</select></label>
        <label className="field"><span>Holding</span><select aria-label={`${title} holding`} value={side.holdingId} onChange={event => chooseHolding(key, event.target.value)}>
          {!accountHoldings.length && <option value="">No holdings yet</option>}
          {accountHoldings.map(item => <option key={item.holdingId} value={item.holdingId}>{item.assetClass === 'cash' ? `${item.priceCurrency} cash` : item.name}</option>)}
          <option value="__new__">+ New holding…</option>
        </select></label>
      </div>
      {kind === 'unit'
        ? <div className="amount-grid">
          <label className="field"><span>Quantity{holding?.unit ? ` (${holding.unit})` : ''}</span><input aria-invalid={Boolean(qtyError)} aria-label={`${title} quantity`} inputMode="decimal" onBlur={touch(`${key}Qty`)} placeholder="1" value={side.qty} onChange={event => setSide(key, current => ({ ...current, qty: event.target.value }), key === 'to' ? 'none' : 'amount', key === 'to')} /></label>
          <label className="field"><span>Price per unit ({currencySymbol(currency).trim()})</span><input aria-invalid={Boolean(priceError)} aria-label={`${title} price per unit`} inputMode="decimal" onBlur={touch(`${key}Price`)} placeholder="0.00" value={side.price} onChange={event => setSide(key, current => ({ ...current, price: event.target.value }), key === 'to' ? 'none' : 'amount', false, key === 'to')} /></label>
        </div>
        : <label className="field big-amount"><span>Amount ({currencySymbol(currency).trim()})</span><input aria-invalid={Boolean(qtyError)} aria-label={`${title} amount`} inputMode="decimal" onBlur={touch(`${key}Qty`)} placeholder="0.00" value={side.qty} onChange={event => setSide(key, current => ({ ...current, qty: event.target.value }), key === 'to' ? 'none' : 'amount', key === 'to')} /></label>}
      {qtyError && <em className="field-error">{qtyError}</em>}
      {priceError && <em className="field-error">{priceError}</em>}
      {kind !== 'none' && value > 0 && <p className="side-total">{kind === 'unit' ? `${money(num(side.qty) * num(side.price), currency)} · ` : ''}{thb(value)}</p>}
    </section>
  }

  const rateLine = (() => {
    if (draft.mode !== 'move') return null
    const from = holdingOf(draft.from.holdingId), to = holdingOf(draft.to.holdingId)
    if (!from || !to) return null
    if (from.holdingId === to.holdingId) return null
    const fromCurrency = from.priceCurrency.toUpperCase(), toCurrency = to.priceCurrency.toUpperCase()
    if (fromCurrency !== toCurrency) {
      const rate = derivedDraftFx(draft, holdings)
      const foreignCurrency = fromCurrency === 'THB' ? toCurrency : fromCurrency
      if (!rate) return null
      if (priceKind(to) === 'unit' && toCurrency === 'USD' && num(draft.to.price) > 0) return `1 ${to.name} = ${money(num(draft.to.price) * rate, 'THB')}`
      return `1 ${foreignCurrency} = ${money(rate, 'THB')}`
    }
    if (priceKind(to) === 'unit' && num(draft.to.price) > 0) return `1 ${to.name} = ${money(num(draft.to.price), toCurrency)}`
    return null
  })()
  const selectedTags = parseTags(draft.tag)

  return <>
    <Sheet title={group ? 'Edit transaction' : 'Add transaction'} onClose={onClose} footer={<>
      {group && <button className="danger-outline" disabled={saving} onClick={() => setConfirmDelete(true)} type="button">Delete</button>}
      <button className="primary-action wide" disabled={saving} onClick={() => void save()} type="button">{saving ? 'Saving…' : 'Save'}</button>
    </>}>
      <div className="segmented" role="tablist" aria-label="Kind">{modes.map(([key, label]) => <button aria-selected={draft.mode === key} className={draft.mode === key ? 'active' : ''} key={key} onClick={() => setMode(key)} role="tab" type="button">{label}</button>)}</div>
      <p className="form-hint">{draft.mode === 'remove' ? 'Money or units leave a holding — spending, a payment, a withdrawal.' : draft.mode === 'add' ? 'Money or units arrive — salary, a refund, a dividend.' : 'Move between holdings, in the same account or to another one.'}</p>
      {draft.mode !== 'add' && sideFields('from', draft.mode === 'move' ? 'From' : 'Remove from')}
      {draft.mode === 'move' && <div className="move-arrow" aria-hidden="true">↓</div>}
      {draft.mode !== 'remove' && sideFields('to', draft.mode === 'move' ? 'To' : 'Add to')}
      {rateLine && <p className="rate-line">{rateLine}</p>}
      {show('same') && errors.same && <em className="field-error">{errors.same}</em>}
      {submitted && errors.holding && <em className="field-error">{errors.holding}</em>}

      <section className="form-card">
        <div className="field-row">
          <label className="field"><span>Date</span><input aria-invalid={Boolean(show('date') && errors.date)} aria-label="Date" max={localDateValue()} onBlur={touch('date')} type="date" value={draft.localDate} onChange={event => update(current => ({ ...current, localDate: event.target.value }))} /></label>
          <label className="field"><span>Time</span><input aria-label="Time" type="time" value={draft.localTime} onChange={event => update(current => ({ ...current, localTime: event.target.value }))} /></label>
        </div>
        {show('date') && errors.date && <em className="field-error">{errors.date}</em>}
        <label className="field"><span>Note</span><input aria-label="Note" placeholder="What was it?" value={draft.note} onChange={event => update(current => ({ ...current, note: event.target.value }))} /></label>
        {draft.carry.source === 'receipt_ai' && <div className="field-row">
          <label className="field"><span>ร้าน</span><input aria-label="Store" placeholder="ชื่อร้าน" value={draft.carry.destination ?? ''} onChange={event => update(current => ({ ...current, carry: { ...current.carry, destination: event.target.value || null } }))} /></label>
          <label className="field"><span>เลขที่รายการ</span><input aria-label="Receipt number" placeholder="เลขที่รายการ" value={draft.carry.transactionNumber ?? ''} onChange={event => update(current => ({ ...current, carry: { ...current.carry, transactionNumber: event.target.value || null } }))} /></label>
        </div>}
        {draft.carry.dateInferred && <p className="form-hint">วันที่เดิมอ่านไม่ได้ กรุณาตรวจสอบวันที่ก่อนบันทึก</p>}
      </section>

      <section className="form-card">
        <h3 className="card-title">Category <small>optional</small></h3>
        <div className="category-chips">{(allCategories ? options : options.filter((category, index) => index < 8 || category.name === draft.category || category.name === ADJUSTMENT)).map(category => <button aria-pressed={draft.category === category.name} className={draft.category === category.name ? 'active' : ''} key={category.id} onClick={() => update(current => ({ ...current, category: current.category === category.name ? '' : category.name }))} type="button">
          <span className="chip-icon"><CategoryIcon iconUrl={category.iconUrl} /></span>{category.name}
        </button>)}{options.length > 9 && <button className="more-chip" onClick={() => setAllCategories(!allCategories)} type="button">{allCategories ? 'Less' : `More (${options.length - 9})`}</button>}</div>
        {draft.category === ADJUSTMENT && <p className="form-hint">Adjustments fix a balance and never count as income or spending.</p>}
      </section>

      <section className="form-card">
        <h3 className="card-title">Tags <small>optional</small></h3>
        {tags.length ? <div className="tag-chips">{tags.map(tag => <button aria-pressed={selectedTags.some(item => item.toLowerCase() === tag.name.toLowerCase())} key={tag.id} onClick={() => update(current => ({ ...current, tag: serializeTags(toggleTag(parseTags(current.tag), tag.name)) }))} type="button">#{tag.name}</button>)}</div>
          : <p className="form-hint">No tags yet. Add them in Settings → Manage tags.</p>}
      </section>

      <section className="form-card">
        <h3 className="card-title">Additional costs <small>fees, tax, shipping…</small></h3>
        {draft.costs.map(cost => {
          const payer = holdingOf(cost.holdingId)
          const error = show(`cost-${cost.key}`) ? errors.costs?.[cost.key] : undefined
          return <div className="cost-line" key={cost.key}>
            <div className="field-row">
              <label className="field"><span>Amount ({currencySymbol(payer?.priceCurrency ?? 'THB').trim()})</span><input aria-invalid={Boolean(error)} aria-label="Cost amount" inputMode="decimal" onBlur={touch(`cost-${cost.key}`)} placeholder="0.00" value={cost.amount} onChange={event => setCost(cost.key, { amount: event.target.value })} /></label>
              <label className="field"><span>Category</span><select aria-label="Cost category" value={cost.category} onChange={event => setCost(cost.key, { category: event.target.value })}>{costCategories.map(name => <option key={name}>{name}</option>)}</select></label>
            </div>
            <div className="field-row">
              <label className="field"><span>Paid from</span><select aria-label="Cost paid from" value={cost.holdingId} onChange={event => setCost(cost.key, { holdingId: event.target.value })}>{payers.map(item => <option key={item.holdingId} value={item.holdingId}>{accounts.find(account => account.accountId === item.accountId)?.name} · {item.assetClass === 'cash' ? `${item.priceCurrency} cash` : item.name}</option>)}</select></label>
              <label className="field"><span>Label</span><input aria-label="Cost label" placeholder="Commission" value={cost.label} onChange={event => setCost(cost.key, { label: event.target.value })} /></label>
            </div>
            {error && <em className="field-error">{error}</em>}
            <button className="text-action danger" onClick={() => update(current => ({ ...current, costs: current.costs.filter(item => item.key !== cost.key) }))} type="button">Remove cost</button>
          </div>
        })}
        <button className="text-action" onClick={() => update(current => ({ ...current, costs: [...current.costs, newCost(payerDefault())] }))} type="button">+ Add cost</button>
      </section>

      <section className="form-card">
        <label className="field"><span>Evidence link <small>optional</small></span><input aria-invalid={Boolean(show('evidence') && errors.evidence)} aria-label="Evidence link" inputMode="url" onBlur={touch('evidence')} placeholder="https://…" value={draft.evidenceUrl} onChange={event => update(current => ({ ...current, evidenceUrl: event.target.value }))} /></label>
        {show('evidence') && errors.evidence && <em className="field-error">{errors.evidence}</em>}
      </section>
      {submitted && hasErrors(errors) && <p className="field-error" role="alert">Check the highlighted fields.</p>}
    </Sheet>
    {newHoldingFor && <HoldingForm level={2} accounts={accounts} accountId={draft[newHoldingFor].accountId} busy={creatingHolding} onClose={() => setNewHoldingFor(undefined)} onSave={input => void createHolding(input)} />}
    {confirmDelete && <ConfirmDialog danger busy={saving} confirmLabel="Delete" message="This removes every line of this transaction from your Sheet." title="Delete this transaction?" onCancel={() => setConfirmDelete(false)} onConfirm={() => void remove()} />}
  </>
}

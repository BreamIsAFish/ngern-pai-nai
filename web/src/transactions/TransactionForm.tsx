import { useMemo, useState } from 'react'
import CategoryIcon from '../categories/CategoryIcon'
import categoryIconBackground from '../categories/categoryIconBackground'
import CategoryPickerDialog from '../categories/CategoryPickerDialog'
import type { Category } from '../categories/model'
import type { Account, Holding } from '../bridge/types'
import type { Tag } from '../tags/model'
import type { Transaction, TransactionDraft, TransactionInput, TransactionType } from './model'
import { draftToUtcInput, localDateValue, localTimeValue, transactionToDraft } from './time'
import validateTransaction from './validation'
import Icon from '../ui/Icon'
import Hamster from '../ui/Hamster'
import isValidAmountInput from './isValidAmountInput'
import { formatTags, parseTags, serializeTags, toggleTag } from '../tags/tagList'
import { transactionTags } from './model'
import changeTransactionType, { defaultTransactionCategory } from './changeTransactionType'

interface Props { accounts?: Account[]; holdings?: Holding[]; categories: Category[]; initialCategoryPickerOpen?: boolean; initialType?: TransactionType; tags: Tag[]; transaction?: Transaction; onCancel(): void; onSubmit(input: TransactionInput): void; onDelete?(): void; onManageCategories?(): void; onManageTags?(): void }

export default function TransactionForm({ accounts = [], holdings = [], categories, initialCategoryPickerOpen = false, initialType = 'expense', tags, transaction, onCancel, onSubmit, onDelete, onManageCategories, onManageTags }: Props) {
  const initialCategory = defaultTransactionCategory[initialType]
  const initial = transaction ? transactionToDraft(transaction) : { localDate: localDateValue(), localTime: localTimeValue(), type: initialType, category: initialCategory, tag: null, amount: 0, note: '', destination: null, transactionNumber: null, source: 'manual' as const, dateInferred: false }
  const [draft, setDraft] = useState<TransactionDraft>(initial)
  const [amount, setAmount] = useState(transaction ? String(transaction.amount) : '')
  const [submitted, setSubmitted] = useState(false)
  const [menu, setMenu] = useState(false)
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(initialCategoryPickerOpen)
  const defaultAccount = transaction?.accountId ?? (localStorage.getItem('selected-account') && localStorage.getItem('selected-account') !== 'all' ? localStorage.getItem('selected-account')! : accounts.find(account => account.inDefaultBoundary && !account.archived)?.accountId ?? '')
  const [accountId, setAccountId] = useState(defaultAccount)
  const defaultHolding = transaction?.holdingId ?? holdings.find(holding => holding.accountId === defaultAccount && holding.assetClass === 'cash' && !holding.archived)?.holdingId ?? holdings.find(holding => holding.accountId === defaultAccount && !holding.archived)?.holdingId ?? ''
  const [holdingId, setHoldingId] = useState(defaultHolding)
  const [taxWithheld, setTaxWithheld] = useState('')
  const amountCurrency = holdings.find(holding => holding.holdingId === holdingId)?.priceCurrency ?? 'THB'
  const errors = submitted ? validateTransaction({ ...draft, amount: Number(amount) }) : {}
  const available = useMemo(() => {
    const items = categories.filter((item) => item.type === draft.type)
    if (draft.type !== 'income') return items
    return [...items, ...(['Dividend', 'Interest'] as const).filter(name => !items.some(item => item.name === name)).map(name => ({ id: `builtin-income-${name.toLowerCase()}`, name, type: 'income' as const, iconUrl: null, isDefault: true, createdAt: '', updatedAt: '' }))]
  }, [categories, draft.type])
  const selectedCategory = available.find((item) => item.name === draft.category)
  const setType = (type: TransactionType) => setDraft((old) => changeTransactionType({ draft: old, type, categories }))
  const submit = () => {
    const next = { ...draft, amount: Number(amount), category: draft.type === 'transfer' ? 'Transfer' : draft.category, dateInferred: draft.source === 'receipt_ai' ? false : draft.dateInferred }
    setSubmitted(true)
    if (Object.keys(validateTransaction(next)).length) return
    const holding = holdings.find(item => item.holdingId === holdingId)
    onSubmit({ ...draftToUtcInput(next), accountId, holdingId, qty: Number(amount), unitPrice: 1, priceCurrency: holding?.priceCurrency ?? 'THB', taxWithheldAmount: Number(taxWithheld) || undefined })
  }
  const confirmDelete = () => { if (onDelete && window.confirm('Delete this transaction? This cannot be undone.')) onDelete() }
  return <main className="transaction-screen">
    <header className="entry-header"><button aria-label="Close" onClick={onCancel} type="button"><Icon name="close" size={22} /></button><strong>{transaction ? 'Edit entry' : 'New entry'}</strong>{transaction ? <div className="more-wrap"><button aria-label="More" onClick={() => setMenu(!menu)} type="button"><Icon name="more" size={24} /></button>{menu && <button className="delete-menu" onClick={confirmDelete} type="button">Delete transaction</button>}</div> : <span />}</header>
    <div className="entry-tabs">{(['expense', 'income', 'transfer'] as const).map((type) => <button className={draft.type === type ? 'active' : ''} key={type} onClick={() => setType(type)} type="button">{type[0].toUpperCase() + type.slice(1)}</button>)}</div>
    <div className="entry-body">
      <label className={`amount-panel ${draft.type}`}><span>Amount</span><div><b>{amountCurrency === 'USD' ? '$' : '฿'}</b><input aria-invalid={Boolean(errors.amount)} aria-label="Amount" autoComplete="off" autoFocus inputMode="decimal" onChange={(event) => { if (isValidAmountInput(event.target.value)) setAmount(event.target.value) }} pattern="[0-9]*([.][0-9]{0,2})?" placeholder="0" required type="text" value={amount} /></div><Hamster className="amount-hamster" pose="seed" size={96} /></label>
      {errors.amount && <em className="field-error">{errors.amount}</em>}
      <section className="entry-details-card">
        <div className="entry-date"><span>Date</span><input aria-label="Date" max={localDateValue()} onChange={(event) => setDraft({ ...draft, localDate: event.target.value })} type="date" value={draft.localDate} /><input aria-label="Time" onChange={(event) => setDraft({ ...draft, localTime: event.target.value })} type="time" value={draft.localTime} /></div>
        {errors.localDate && <em className="field-error">{errors.localDate}</em>}
        {draft.type !== 'transfer' && <div className="entry-date"><label htmlFor="entry-account">Account</label><select id="entry-account" aria-label="Account" value={accountId} onChange={event => { setAccountId(event.target.value); setHoldingId(holdings.find(holding => holding.accountId === event.target.value && holding.assetClass === 'cash' && !holding.archived)?.holdingId ?? '') }}>{accounts.filter(account => !account.archived).map(account => <option key={account.accountId} value={account.accountId}>{account.name}</option>)}</select></div>}
        {draft.type !== 'transfer' && <div className="entry-date"><label htmlFor="entry-holding">Holding</label><select id="entry-holding" aria-label="Holding" value={holdingId} onChange={event => setHoldingId(event.target.value)}>{holdings.filter(holding => holding.accountId === accountId && !holding.archived).map(holding => <option key={holding.holdingId} value={holding.holdingId}>{holding.symbol} {holding.name}</option>)}</select></div>}
        <label className="note-panel"><span>Note</span><input aria-invalid={Boolean(errors.note)} onChange={(event) => setDraft({ ...draft, note: event.target.value })} placeholder="Add note" value={draft.note} /></label>
        {errors.note && <em className="field-error">{errors.note}</em>}
        {draft.type === 'transfer' && <label className="note-panel"><span>Destination</span><input onChange={(event) => setDraft({ ...draft, destination: event.target.value || null })} placeholder="Account or destination" value={draft.destination ?? ''} /></label>}
        {draft.type !== 'transfer' && <div className="entry-tags"><span>Tags</span><button aria-label="Choose tags" onClick={() => setCategoryPickerOpen(true)} type="button">{draft.tag ? formatTags(draft.tag) : '+ tag'}</button></div>}
        {draft.source === 'receipt_ai' && <>
          {draft.type === 'expense' && <label className="note-panel"><span><Icon name="store" /></span><input onChange={(event) => setDraft({ ...draft, destination: event.target.value || null })} placeholder="ชื่อร้าน" value={draft.destination ?? ''} /></label>}
          <label className="note-panel"><span><Icon name="receipt" /></span><input onChange={(event) => setDraft({ ...draft, transactionNumber: event.target.value || null })} placeholder="เลขที่รายการ" value={draft.transactionNumber ?? ''} /></label>
          {draft.dateInferred && <p className="receipt-date-warning">วันที่เดิมอ่านไม่ได้ กรุณาตรวจสอบวันที่ก่อนบันทึก</p>}
        </>}
      </section>
      {draft.type !== 'transfer' && <section className="entry-category-card">
        <button aria-invalid={Boolean(errors.category)} aria-label={draft.category ? `Category, ${draft.category}` : 'Choose category'} className={`category-selection-button ${categoryPickerOpen ? 'open' : ''}`} onClick={() => setCategoryPickerOpen(true)} type="button"><span className="category-selection-icon" style={{ background: categoryIconBackground(draft.type) }}><CategoryIcon iconUrl={selectedCategory?.iconUrl ?? null} /></span><span><strong>{draft.category || 'Choose category / tag'}</strong>{draft.tag && <small>{formatTags(draft.tag)}</small>}</span><Icon name="chevron-right" size={20} /></button>
        <div className="entry-category-grid">{available.map((category) => <button aria-label={category.name} aria-pressed={draft.category === category.name} key={category.id} onClick={() => setDraft({ ...draft, category: category.name })} type="button"><span className="entry-category-icon" style={{ background: categoryIconBackground(category.type) }}><CategoryIcon iconUrl={category.iconUrl} /></span><span>{category.name}</span></button>)}</div>
      </section>}
      {errors.category && <em className="field-error">{errors.category}</em>}
      {draft.type === 'income' && ['Dividend', 'Interest'].includes(draft.category) && <label className="note-panel tax-withheld"><span>Tax withheld</span><input aria-label="Tax withheld" inputMode="decimal" onChange={event => setTaxWithheld(event.target.value)} value={taxWithheld} /></label>}
      {draft.type !== 'transfer' && <button className="future-option" disabled title="Coming later" type="button"><Icon name="repeat" /> <span>Schedule again</span><small>Coming later</small></button>}
      {draft.type === 'transfer' && <p className="transfer-help">Transfers are excluded from income and expense totals. Use them for moving money between accounts.</p>}
    </div>
    <div className="save-entry-wrap"><Hamster pose="peek" size={64} /><button className="save-entry" onClick={submit} type="button">Save</button></div>
    {categoryPickerOpen && <CategoryPickerDialog
      categories={available}
      onCancel={() => setCategoryPickerOpen(false)}
      onClearTag={() => setDraft({ ...draft, tag: null })}
      onManageCategories={() => { setCategoryPickerOpen(false); onManageCategories?.() }}
      onManageTags={() => { setCategoryPickerOpen(false); onManageTags?.() }}
      onSelectCategory={(category) => { setDraft({ ...draft, category: category.name }); setCategoryPickerOpen(false) }}
      onToggleTag={(tag) => setDraft({ ...draft, tag: serializeTags(toggleTag(parseTags(draft.tag), tag.name)) })}
      selectedCategory={draft.category}
      selectedTags={transactionTags(draft)}
      tags={tags}
    />}
  </main>
}

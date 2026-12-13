import { type CSSProperties, useEffect, useMemo, useState } from 'react'
import CategoryIcon from '../categories/CategoryIcon'
import type { Category } from '../categories/model'
import type { LedgerGroup } from '../ledger/engine'
import { dayLabel, monthLabel, shiftMonth, thb } from '../ledger/format'
import type { LedgerData } from '../ledger/useLedgerData'
import MonthPickerDialog from '../month-picker/MonthPickerDialog'
import BottomNav from '../ui/BottomNav'
import Icon from '../ui/Icon'
import { breakdown, noTag, summaryEntries, type SummaryKind } from './summaryEntries'
import '../home/home.css'

interface Props {
  data: LedgerData
  categories: Category[]
  month: string
  latestMonth: string
  loading?: boolean
  readOnly?: boolean
  monthPickerOpenInitially?: boolean
  onAdd(): void
  onScanReceipt(): void
  onOpenProfile(): void
  onBack(): void
  onChangeMonth(value: string): void
  onOpenGroup(group: LedgerGroup): void
}

const palette = ['var(--chart-color-1)', 'var(--chart-color-2)', 'var(--chart-color-3)', 'var(--chart-color-4)', 'var(--chart-color-5)']
const kinds: [SummaryKind, string][] = [['expense', 'Spending'], ['income', 'Income'], ['transfer', 'Transfers']]

/** Where the money went this month, for the accounts inside the chosen boundary. */
export default function SummaryPage({ data, categories, month, latestMonth, loading, readOnly, monthPickerOpenInitially = false, onAdd, onScanReceipt, onOpenProfile, onBack, onChangeMonth, onOpenGroup }: Props) {
  const { accounts, holdings, pricing, groups } = data
  const [kind, setKind] = useState<SummaryKind>('expense')
  const [by, setBy] = useState<'category' | 'tag'>('category')
  const [drill, setDrill] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(monthPickerOpenInitially)
  const [showBoundary, setShowBoundary] = useState(false)
  const [stored, setStored] = useState<string[] | null>(() => { const value = localStorage.getItem('summary-boundary'); return value ? JSON.parse(value) as string[] : null })
  const active = accounts.filter(account => !account.archived).sort((a, b) => a.order - b.order)
  const defaults = active.filter(account => account.inDefaultBoundary).map(account => account.accountId)
  const boundaryIds = stored ?? defaults
  const boundaryKey = boundaryIds.join(',')
  const boundary = useMemo(() => new Set(boundaryKey ? boundaryKey.split(',') : []), [boundaryKey])
  useEffect(() => { if (stored) localStorage.setItem('summary-boundary', JSON.stringify(stored)); else localStorage.removeItem('summary-boundary') }, [stored])

  const monthGroups = useMemo(() => groups.filter(group => group.date.slice(0, 7) === month), [groups, month])
  const totals = useMemo(() => summaryEntries(monthGroups, boundary, pricing, holdings, id => accounts.find(account => account.accountId === id)?.name ?? id), [monthGroups, boundary, pricing, holdings, accounts])
  const entries = totals.entries.filter(entry => entry.kind === kind)
  const grouping = kind === 'transfer' ? 'tag' : by
  const rows = breakdown(entries, grouping).map((row, index) => ({ ...row, color: palette[index % palette.length] }))
  const total = entries.reduce((sum, entry) => sum + (entry.moved ? 0 : entry.amount), 0)
  const breakdownTotal = entries.reduce((sum, entry) => sum + entry.amount, 0)
  const keysOf = (entry: typeof entries[number]) => grouping === 'category' ? [entry.category] : entry.tags.length ? entry.tags : [noTag]
  const drillEntries = drill === null ? [] : entries.filter(entry => keysOf(entry).includes(drill))
  const gradient = rows.length && breakdownTotal > 0
    ? rows.map((row, index) => `${row.color} ${rows.slice(0, index).reduce((sum, item) => sum + item.amount, 0) / breakdownTotal * 100}% ${rows.slice(0, index + 1).reduce((sum, item) => sum + item.amount, 0) / breakdownTotal * 100}%`).join(',')
    : 'var(--track) 0 100%'
  const iconFor = (name: string) => categories.find(category => category.name === name && category.type === kind)?.iconUrl ?? null
  const label = (name: string) => grouping === 'tag' && name !== noTag ? `#${name}` : name
  const toggleAccount = (id: string, on: boolean) => setStored(current => { const base = current ?? defaults; return on ? [...new Set([...base, id])] : base.filter(item => item !== id) })
  const transferCount = totals.entries.filter(entry => entry.kind === 'transfer').length

  return <main aria-busy={loading} className="summary-page minimal-page">
    <header className="home-topbar">
      {drill === null ? <h1 className="page-title">Summary</h1> : <button aria-label="Back to Summary" className="icon-button" onClick={() => setDrill(null)} type="button"><Icon name="back" size={20} /></button>}
      <div className="month-nav">
        <button aria-label="Previous month" className="icon-button" onClick={() => onChangeMonth(shiftMonth(month, -1))} type="button"><Icon name="back" size={20} /></button>
        <button aria-label={`Select month, ${monthLabel(month)}`} className="month-label-button" onClick={() => setPickerOpen(true)} type="button"><strong>{monthLabel(month)}</strong></button>
        <button aria-label="Next month" className="icon-button" disabled={month >= latestMonth} onClick={() => onChangeMonth(shiftMonth(month, 1))} type="button"><Icon name="chevron-right" size={20} /></button>
      </div>
    </header>
    {drill !== null ? <section className="summary-drill">
      <div className="drill-head"><h2>{label(drill)}</h2><b>{thb(drillEntries.reduce((sum, entry) => sum + entry.amount, 0))}</b><small>{drillEntries.length} {drillEntries.length === 1 ? 'entry' : 'entries'}</small></div>
      <div className="activity">{drillEntries.map(entry => <button className="activity-row" key={entry.key} onClick={() => onOpenGroup(entry.group)} type="button">
        <span className="row-mark">{iconFor(entry.category) ? <CategoryIcon iconUrl={iconFor(entry.category)} /> : '·'}</span>
        <span className="row-copy"><strong>{entry.title}</strong><small>{[entry.group.legs[0]?.note && entry.group.legs[0].note !== entry.title ? entry.group.legs[0].note : '', dayLabel(entry.group.date)].filter(Boolean).join(' · ')}</small></span>
        <span className="row-amount"><b>{thb(entry.amount)}</b></span>
      </button>)}</div>
    </section> : <>
      <button aria-expanded={showBoundary} className="boundary-toggle" onClick={() => setShowBoundary(!showBoundary)} type="button"><span>Counting <b>{active.filter(account => boundary.has(account.accountId)).map(account => account.name).join(', ') || 'no accounts'}</b></span><small>Change</small></button>
      {showBoundary && <section aria-label="Summary boundary" className="boundary-panel form-card">
        {active.map(account => <label className="switch-row" key={account.accountId}><span><strong>{account.name}</strong></span><input aria-label={`Count ${account.name}`} checked={boundary.has(account.accountId)} onChange={event => toggleAccount(account.accountId, event.target.checked)} role="switch" type="checkbox" /></label>)}
        <button className="text-action" onClick={() => setStored(null)} type="button">Use default accounts</button>
      </section>}
      <div className="segmented" role="tablist" aria-label="Summary type">{kinds.map(([key, text]) => <button aria-selected={kind === key} className={kind === key ? 'active' : ''} key={key} onClick={() => { setKind(key); setDrill(null) }} role="tab" type="button">{text}</button>)}</div>
      <section className="summary-total">
        <div aria-label={`${kind} total ${thb(total)}`} className="donut" role="img" style={{ background: `conic-gradient(${gradient})` }}><div /></div>
        <div className="summary-total-copy">
          <small>{kind === 'expense' ? 'Spent' : kind === 'income' ? 'Income' : 'Moved between counted accounts'}</small>
          <strong>{thb(total)}</strong>
          <small>{entries.length} {entries.length === 1 ? 'entry' : 'entries'}{kind === 'transfer' ? ' · not counted' : ''}</small>
        </div>
      </section>
      <div className="summary-lines">
        {totals.movedOut > 0 && <span>Moved out of counted accounts <b>{thb(totals.movedOut)}</b></span>}
        {totals.movedIn > 0 && <span>Moved in from other accounts <b>{thb(totals.movedIn)}</b></span>}
        {kind !== 'transfer' && transferCount > 0 && <span>{transferCount} {transferCount === 1 ? 'transfer' : 'transfers'} not counted</span>}
      </div>
      {kind !== 'transfer' && <div className="segmented small" role="tablist" aria-label="Group by"><button aria-selected={by === 'category'} className={by === 'category' ? 'active' : ''} onClick={() => setBy('category')} role="tab" type="button">Categories</button><button aria-selected={by === 'tag'} className={by === 'tag' ? 'active' : ''} onClick={() => setBy('tag')} role="tab" type="button">Tags</button></div>}
      <div className="breakdown">{rows.map(row => <button aria-label={`${label(row.name)}, ${row.count} ${row.count === 1 ? 'entry' : 'entries'}, ${thb(row.amount)}`} key={row.name} onClick={() => { setDrill(row.name); window.scrollTo(0, 0) }} style={{ '--breakdown-color': row.color } as CSSProperties} type="button">
        <span className="row-mark">{grouping === 'category' && iconFor(row.name) ? <CategoryIcon iconUrl={iconFor(row.name)} /> : <i className="swatch" />}</span>
        <span className="row-copy"><strong>{label(row.name)}</strong><small>{row.count} {row.count === 1 ? 'entry' : 'entries'} · {breakdownTotal ? Math.round(row.amount / breakdownTotal * 100) : 0}%</small></span>
        <span className="row-amount"><b>{thb(row.amount)}</b></span>
        <span aria-hidden="true" className="bar"><span style={{ width: `${total ? row.amount / total * 100 : 0}%` }} /></span>
      </button>)}{!rows.length && <p className="empty-note">No {kind === 'expense' ? 'spending' : kind === 'income' ? 'income' : 'transfers'} this month.</p>}</div>
    </>}
    <BottomNav active="summary" readOnly={readOnly} onHome={onBack} onSummary={() => { setDrill(null); window.scrollTo(0, 0) }} onAdd={onAdd} onScanReceipt={onScanReceipt} onProfile={onOpenProfile} />
    {pickerOpen && <MonthPickerDialog latestMonth={latestMonth} month={month} onCancel={() => setPickerOpen(false)} onSelect={value => { setPickerOpen(false); onChangeMonth(value) }} />}
  </main>
}

import { type CSSProperties, useEffect, useMemo, useState } from 'react'
import CategoryIcon from '../categories/CategoryIcon'
import categoryIconBackground from '../categories/categoryIconBackground'
import type { Category } from '../categories/model'
import MonthPickerDialog from '../month-picker/MonthPickerDialog'
import type { Transaction, TransactionType } from '../transactions/model'
import TransactionList from '../transactions/TransactionList'
import { transactionLocalMonth } from '../transactions/time'
import Icon from '../ui/Icon'
import Hamster from '../ui/Hamster'
import BottomNav from '../ui/BottomNav'
import filterBreakdownEntries, { type Breakdown, breakdownKeys, uncategorizedLabel } from './filterBreakdownEntries'
import { summarizeBoundary } from './boundarySummary'
import type { Account } from '../bridge/types'
import type { Price } from '../bridge/types'
import bridge from '../bridge/client'
import { latestPrice } from '../ledger/derived'

interface Props {
  categories: Category[]
  initialView?: 'chart' | 'list'
  monthPickerOpenInitially?: boolean
  latestMonth: string
  loading: boolean
  month: string
  transactions: Transaction[]
  accounts: Account[]
  readOnly?: boolean
  onAdd(): void
  onScanReceipt(): void
  onOpenProfile(): void
  onBack(): void
  onChangeMonth(value: string): void
  onEdit(item: Transaction): void
}

const money = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const palette = ['var(--chart-color-1)', 'var(--chart-color-2)', 'var(--chart-color-3)', 'var(--chart-color-4)', 'var(--chart-color-5)']

export default function SummaryPage({ accounts, categories, initialView = 'chart', latestMonth, loading, month, monthPickerOpenInitially = false, transactions, readOnly = false, onAdd, onScanReceipt, onOpenProfile, onBack, onChangeMonth, onEdit }: Props) {
  const [type, setType] = useState<TransactionType>('expense')
  const [breakdown, setBreakdown] = useState<Breakdown>('category')
  const [drillName, setDrillName] = useState<string | null>(null)
  const [view, setView] = useState(initialView)
  const [monthPickerOpen, setMonthPickerOpen] = useState(monthPickerOpenInitially)
  const [boundaryIds, setBoundaryIds] = useState<string[]>(() => {
    const stored = localStorage.getItem('summary-boundary')
    return stored ? JSON.parse(stored) as string[] : []
  })
  const [boundaryInitialized, setBoundaryInitialized] = useState(() => localStorage.getItem('summary-boundary') !== null)
  const [showBoundary, setShowBoundary] = useState(false)
  const [prices, setPrices] = useState<Price[]>([])
  useEffect(() => { void bridge.request('prices.list', {}).then(setPrices).catch(() => {}) }, [])
  const boundary = new Set((boundaryInitialized ? boundaryIds : accounts.filter(account => account.inDefaultBoundary && !account.archived).map(account => account.accountId)))
  const summaryEnd = `${month}-31`
  const usdToThb = latestPrice('fx-usdthb', summaryEnd, prices)?.price ?? 35
  const boundarySummary = useMemo(() => {
    const monthRows = transactions.filter(item => transactionLocalMonth(item) === month)
    const summary = summarizeBoundary(monthRows.filter(item => Boolean(item.groupId)), boundary, usdToThb)
    for (const row of monthRows.filter(item => !item.groupId && boundary.has(item.accountId ?? 'kbank'))) {
      if (row.type === 'expense' || row.type === 'income') {
        const categories = row.type === 'expense' ? summary.expense : summary.income
        const category = row.category ?? uncategorizedLabel
        categories[category] = (categories[category] ?? 0) + row.amount
      } else summary.transfers += row.amount
    }
    return summary
  }, [transactions, month, boundaryIds, boundaryInitialized, accounts, usdToThb])
  useEffect(() => { if (!boundaryInitialized && accounts.length) { setBoundaryIds(accounts.filter(account => account.inDefaultBoundary && !account.archived).map(account => account.accountId)); setBoundaryInitialized(true) } }, [accounts, boundaryInitialized])
  useEffect(() => { if (boundaryInitialized) localStorage.setItem('summary-boundary', JSON.stringify(boundaryIds)) }, [boundaryIds, boundaryInitialized])
  const rows = useMemo(() => transactions.filter((item) => transactionLocalMonth(item) === month), [month, transactions])
  const selectedCategories = type === 'expense' ? boundarySummary.expense : type === 'income' ? boundarySummary.income : {}
  const selectedTotal = Object.values(selectedCategories).reduce((sum, amount) => sum + amount, 0)
  const selected = rows.filter(item => boundary.has(item.accountId ?? 'kbank') && (item.type === type || (type === 'expense' ? item.direction === 'REMOVE' : item.direction === 'ADD')))
  // A transaction with multiple tags contributes its amount and count under each selected tag.
  const grouped = breakdown === 'category' ? selectedCategories : selected.reduce<Record<string, number>>((result, item) => breakdownKeys(item, breakdown).reduce((next, key) => ({ ...next, [key]: (next[key] ?? 0) + item.amount }), result), {})
  const groups = Object.entries(grouped)
    .map(([name, amount]) => ({ name, amount, count: selected.filter((item) => breakdownKeys(item, breakdown).includes(name)).length }))
    .sort((a, b) => b.amount - a.amount)
    .map((group, index) => ({
      ...group,
      color: breakdown === 'category' && group.name === uncategorizedLabel ? 'var(--chart-color-5)' : palette[index % palette.length],
      iconUrl: breakdown === 'category'
        ? categories.find((category) => category.type === type && category.name === group.name)?.iconUrl ?? null
        : null,
    }))
  const drillEntries = drillName === null ? [] : filterBreakdownEntries(rows, { breakdown, name: drillName, type })
  const drillTotal = drillEntries.reduce((sum, item) => sum + item.amount, 0)
  const gradient = groups.length
    ? groups.map((group, index) => `${group.color} ${groups.slice(0, index).reduce((sum, item) => sum + item.amount, 0) / selectedTotal * 100}% ${groups.slice(0, index + 1).reduce((sum, item) => sum + item.amount, 0) / selectedTotal * 100}%`).join(',')
    : '#1d1d22 0 100%'
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' }).format(new Date(`${month}-01T12:00:00`))
  const shiftMonth = (amount: number) => {
    const [year, monthNumber] = month.split('-').map(Number)
    const value = new Date(year, monthNumber - 1 + amount, 1)
    onChangeMonth(`${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`)
  }

  return <main aria-busy={loading} className="summary-page">
    <header className="summary-header">
      {drillName === null
        ? <strong className="summary-title">Summary</strong>
        : <button aria-label="Back to Summary" className="summary-drill-back" onClick={() => setDrillName(null)} type="button"><Icon name="back" size={24} /></button>}
      <div className="summary-month-nav">
        <button aria-label="Previous month" onClick={() => shiftMonth(-1)} type="button"><Icon name="back" size={18} /></button>
        <button aria-label={`Select month, ${monthLabel}`} className="month-label-button" onClick={() => setMonthPickerOpen(true)} type="button"><strong>{monthLabel}</strong></button>
        <button aria-label="Next month" disabled={month >= latestMonth} onClick={() => shiftMonth(1)} type="button"><Icon name="chevron-right" size={18} /></button>
      </div>
    </header>
    {drillName !== null ? <section className="summary-drill">
      <header className="summary-drill-header">
        <span className="breakdown-icon" style={{ background: categoryIconBackground(type) }}>{breakdown === 'category' ? <CategoryIcon iconUrl={categories.find((category) => category.type === type && category.name === drillName)?.iconUrl ?? null} /> : <Icon name="tag" />}</span>
        <div><h1>{breakdown === 'tag' && drillName !== 'No tag' ? `#${drillName}` : drillName}</h1><small>{drillEntries.length} {type} {drillEntries.length === 1 ? 'entry' : 'entries'}</small></div>
        <b>฿{money.format(drillTotal)}</b>
      </header>
      <TransactionList categories={categories} onEdit={onEdit} transactions={drillEntries} />
    </section> : <>
    <button className="summary-boundary-toggle" aria-expanded={showBoundary} onClick={() => setShowBoundary(!showBoundary)} type="button">Boundary · {accounts.filter(account => boundary.has(account.accountId)).map(account => account.name).join(', ') || 'No accounts'} <span>Choose</span></button>
    {showBoundary && <section aria-label="Summary boundary" className="summary-boundary"><div>{accounts.filter(account => !account.archived).map(account => <label key={account.accountId}><input type="checkbox" checked={boundary.has(account.accountId)} onChange={event => { setBoundaryInitialized(true); setBoundaryIds(current => event.target.checked ? [...current, account.accountId] : current.filter(id => id !== account.accountId)) }} />{account.name}</label>)}</div><div className="summary-boundary-actions"><button onClick={() => { setBoundaryIds(accounts.filter(account => account.inDefaultBoundary && !account.archived).map(account => account.accountId)); setBoundaryInitialized(true) }} type="button">Reset to default</button><button onClick={() => setShowBoundary(false)} type="button">Save</button></div></section>}
    <div className="summary-tabs">{(['expense', 'income', 'transfer'] as const).map((value) => <button className={type === value ? 'active' : ''} key={value} onClick={() => setType(value)} type="button">{value}</button>)}</div>
    <div className="summary-boundary-lines"><span><label>Transfers (not counted)</label><b>฿{money.format(boundarySummary.transfers)}</b></span><span><label>Moved out</label><b>฿{money.format(boundarySummary.movedOut)}</b></span><span><label>Moved in</label><b>฿{money.format(boundarySummary.movedIn)}</b></span>{boundarySummary.adjustments > 0 && <span><label>Adjustments (not counted)</label><b>฿{money.format(boundarySummary.adjustments)}</b></span>}</div>
    <section className="chart-area">
      <div className="chart-tools"><button aria-label="Chart view" className={view === 'chart' ? 'active' : ''} onClick={() => setView('chart')} type="button"><Icon name="chart" /></button><button aria-label="List view" className={view === 'list' ? 'active' : ''} onClick={() => setView('list')} type="button"><Icon name="list" /></button></div>
      {view === 'chart' && <section className="summary-chart-card">
        <div aria-label={`${type} total ${money.format(selectedTotal)}`} className="donut" role="img" style={{ background: `conic-gradient(${gradient})` }}><div><span>Total</span><strong>฿{money.format(selectedTotal)}</strong></div></div>
        <div className="chart-legend">{groups.map((group) => <span key={group.name} style={{ '--breakdown-color': group.color } as CSSProperties}><i />{group.name} {selectedTotal ? Math.round(group.amount / selectedTotal * 100) : 0}%</span>)}<small>{selected.length} {type} {selected.length === 1 ? 'entry' : 'entries'}</small></div>
        <Hamster className="chart-hamster" pose="peek" size={80} />
      </section>}
      <div className="breakdown-tabs"><button className={breakdown === 'category' ? 'active' : ''} onClick={() => setBreakdown('category')} type="button">Categories</button><button className={breakdown === 'tag' ? 'active' : ''} onClick={() => setBreakdown('tag')} type="button">Tags</button></div>
      <div className="breakdown-list">{groups.map((group) => <button aria-label={`${group.name}, ${group.count} ${group.count === 1 ? 'entry' : 'entries'}, ฿${money.format(group.amount)}`} key={group.name} onClick={() => { setDrillName(group.name); window.scrollTo(0, 0) }} style={{ '--breakdown-color': group.color } as CSSProperties} type="button">
        <span className="breakdown-icon" style={{ background: categoryIconBackground(type) }}>{breakdown === 'category' ? <CategoryIcon iconUrl={group.iconUrl} /> : <Icon name="tag" />}</span>
        <strong className="breakdown-name"><span><span aria-hidden="true" className="breakdown-color" />{group.name}</span><small>{group.count} {group.count === 1 ? 'entry' : 'entries'}</small></strong><b>฿{money.format(group.amount)}</b>
        <span aria-hidden="true" className="breakdown-track"><span style={{ width: `${selectedTotal ? group.amount / selectedTotal * 100 : 0}%` }} /></span>
      </button>)}{!groups.length && <p>No {type} entries this month.</p>}</div>
      {groups.length > 0 && <div className="summary-tip"><Hamster pose="sleep" size={60} /><p>{groups[0].name} is {selectedTotal ? Math.round(groups[0].amount / selectedTotal * 100) : 0}% of your {type === 'expense' ? 'spending' : type === 'income' ? 'income' : 'transfers'} this month.</p></div>}
    </section>
    </>}
    <BottomNav active="summary" readOnly={readOnly} onHome={onBack} onSummary={() => { setDrillName(null); window.scrollTo(0, 0) }} onAdd={onAdd} onScanReceipt={onScanReceipt} onProfile={onOpenProfile} />
    {monthPickerOpen && <MonthPickerDialog latestMonth={latestMonth} month={month} onCancel={() => setMonthPickerOpen(false)} onSelect={(value) => { setMonthPickerOpen(false); onChangeMonth(value) }} />}
  </main>
}

import { lazy, Suspense, useMemo, useState } from 'react'
import type { Price } from '../bridge/types'
import type { Category } from '../categories/model'
import { cardFigures, monthEnd, quantitiesAt, type LedgerGroup } from '../ledger/engine'
import { monthLabel, shiftMonth } from '../ledger/format'
import type { LedgerData } from '../ledger/useLedgerData'
import MonthPickerDialog from '../month-picker/MonthPickerDialog'
import { localDateValue } from '../transactions/time'
import BottomNav from '../ui/BottomNav'
import Icon from '../ui/Icon'
import AccountCarousel, { type CardFigure } from './AccountCarousel'
import ActivityList from './ActivityList'
import './home.css'

const ProfitView = lazy(() => import('./ProfitView'))

interface Props {
  data: LedgerData
  categories: Category[]
  month: string
  selected: string
  readOnly?: boolean
  loading?: boolean
  monthPickerOpenInitially?: boolean
  onSelect(id: string): void
  onMonthChange(month: string): void
  onOpenGroup(group: LedgerGroup): void
  onAdd(): void
  onAddAccount(): void
  onEditAccount(id: string): void
  onOpenAccount(id: string): void
  onOpenSearch(): void
  onOpenSummary(): void
  onOpenProfile(): void
  onScanReceipt(): void
  onSavePrices(prices: Price[]): Promise<void>
}

/** Account-first home: cards, then this month's activity or profit for the selected card. */
export default function HomePage({ data, categories, month, selected, readOnly, loading, monthPickerOpenInitially, onSelect, onMonthChange, onOpenGroup, onAdd, onAddAccount, onEditAccount, onOpenAccount, onOpenSearch, onOpenSummary, onOpenProfile, onScanReceipt, onSavePrices }: Props) {
  const [tab, setTab] = useState<'activity' | 'profit'>(() => (sessionStorage.getItem('home-tab') as 'activity' | 'profit' | null) ?? 'activity')
  const [pickerOpen, setPickerOpen] = useState(monthPickerOpenInitially ?? false)
  const today = localDateValue()
  const latestMonth = today.slice(0, 7)
  const { accounts, pricing, groups } = data
  const active = useMemo(() => accounts.filter(account => !account.archived).sort((a, b) => a.order - b.order), [accounts])
  const boundary = useMemo(() => new Set(active.filter(account => account.inDefaultBoundary).map(account => account.accountId)), [active])
  const scope = selected === 'all' || active.some(account => account.accountId === selected) ? selected : 'all'
  const end = monthEnd(month) < today ? monthEnd(month) : today

  const cards: CardFigure[] = useMemo(() => {
    const qty = quantitiesAt(end, pricing.legs)
    const all = cardFigures('all', month, today, pricing)
    return [
      { id: 'all', name: 'All', ...all },
      ...active.map(account => {
        const figures = cardFigures(account.accountId, month, today, pricing)
        const currency = account.baseCurrency.toUpperCase()
        const foreignCash = currency === account.baseCurrency.toUpperCase() ? undefined : data.holdings.filter(holding => holding.accountId === account.accountId && holding.priceCurrency.toUpperCase() === currency)
          .reduce((sum, holding) => sum + (qty[holding.holdingId] ?? 0), 0)
        return { id: account.accountId, name: account.name, ...figures, foreign: foreignCash === undefined ? undefined : { amount: foreignCash, currency } }
      }),
    ]
  }, [active, data.holdings, end, month, pricing, today])

  const monthGroups = useMemo(() => groups.filter(group => group.date.slice(0, 7) === month && (scope === 'all' || group.legs.some(leg => leg.accountId === scope))), [groups, month, scope])
  const chooseTab = (value: 'activity' | 'profit') => { setTab(value); sessionStorage.setItem('home-tab', value) }

  return <main aria-busy={loading} className="home-page">
    <header className="home-topbar">
      <div className="month-nav">
        <button aria-label="Previous month" className="icon-button" onClick={() => onMonthChange(shiftMonth(month, -1))} type="button"><Icon name="back" size={20} /></button>
        <button aria-label={`Select month, ${monthLabel(month)}`} className="month-label-button" onClick={() => setPickerOpen(true)} type="button"><strong>{monthLabel(month)}</strong></button>
        <button aria-label="Next month" className="icon-button" disabled={month >= latestMonth} onClick={() => onMonthChange(shiftMonth(month, 1))} type="button"><Icon name="chevron-right" size={20} /></button>
      </div>
      <button aria-label="Search" className="icon-button" onClick={onOpenSearch} type="button"><Icon name="search" size={20} /></button>
    </header>
    {active.length === 0 && data.loaded
      ? <section className="empty-accounts"><strong>Start with your accounts</strong><p>Add the bank, wallet or broker accounts you use.</p><button className="primary-action" disabled={readOnly} onClick={onAddAccount} type="button">+ Add account</button></section>
      : <AccountCarousel cards={cards} readOnly={readOnly} selected={scope} onAddAccount={onAddAccount} onEditAccount={onEditAccount} onOpenAccount={onOpenAccount} onSelect={onSelect} />}
    <div className="segmented" role="tablist" aria-label="Home view">
      <button aria-selected={tab === 'activity'} className={tab === 'activity' ? 'active' : ''} onClick={() => chooseTab('activity')} role="tab" type="button">Activity</button>
      <button aria-selected={tab === 'profit'} className={tab === 'profit' ? 'active' : ''} onClick={() => chooseTab('profit')} role="tab" type="button">Profit</button>
    </div>
    {tab === 'activity'
      ? <ActivityList accounts={accounts} boundary={boundary} categories={categories} groups={monthGroups} holdings={data.holdings} pricing={pricing} scope={scope} onOpen={onOpenGroup} />
      : <Suspense fallback={<div className="lazy-fallback" role="status">Loading…</div>}><ProfitView end={end} holdings={data.holdings} pricing={pricing} readOnly={readOnly} scope={scope} onSavePrices={onSavePrices} /></Suspense>}
    <BottomNav active="home" readOnly={readOnly} onHome={() => window.scrollTo({ top: 0, behavior: 'smooth' })} onSummary={onOpenSummary} onAdd={onAdd} onScanReceipt={onScanReceipt} onProfile={onOpenProfile} />
    {pickerOpen && <MonthPickerDialog latestMonth={latestMonth} month={month} onCancel={() => setPickerOpen(false)} onSelect={value => { setPickerOpen(false); onMonthChange(value) }} />}
  </main>
}

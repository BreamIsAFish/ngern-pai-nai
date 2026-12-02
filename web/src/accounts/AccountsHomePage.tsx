import { useEffect, useMemo, useRef, useState } from 'react'
import bridge from '../bridge/client'
import type { Account, Holding, Price } from '../bridge/types'
import { latestPrice, realizedProfit, unrealized } from '../ledger/derived'
import type { Transaction } from '../transactions/model'
import { localDateValue } from '../transactions/time'
import BottomNav from '../ui/BottomNav'
import Icon from '../ui/Icon'
import SleepingHamster from './SleepingHamster'
import MonthPickerDialog from '../month-picker/MonthPickerDialog'
import { holdingValues, selectedBoundary, transactionLegs, visibleGroups } from './ledger'
import './accounts.css'

interface Props {
  busy: boolean
  month: string
  transactions: Transaction[]
  onAdd(): void
  onEdit(transaction: Transaction): void
  onMonthChange(month: string): void
  onOpenProfile(): void
  onOpenSearch(): void
  onOpenSummary(): void
  onScanReceipt(): void
  onRefresh(): void
  openManager?: boolean
  readOnly?: boolean
  monthPickerOpenInitially?: boolean
}

const cash = (n: number, currency = 'THB') => `${currency === 'USD' ? '$' : '฿'}${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n)}`
const date = localDateValue()
const genId = () => `g-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

export default function AccountsHomePage(props: Props) {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [prices, setPrices] = useState<Price[]>([])
  const [ledger, setLedger] = useState<Transaction[]>(props.transactions)
  const previousPropRows = useRef(props.transactions)
  const [selected, setSelected] = useState<string>(() => localStorage.getItem('selected-account') ?? 'all')
  const [tab, setTab] = useState<'ledger' | 'investments' | 'profit'>('ledger')
  const [dimeCurrency, setDimeCurrency] = useState<'THB' | 'USD'>('THB')
  const [period, setPeriod] = useState<'1M' | '3M' | 'YTD' | '1Y' | 'All'>('1M')
  const [form, setForm] = useState<'select' | 'holding' | null>(null)
  const [mode, setMode] = useState<'Transfer' | 'Add' | 'Remove'>('Transfer')
  const [editingGroupId, setEditingGroupId] = useState<string>()
  const [editingDate, setEditingDate] = useState<string>()
  const [fromAccount, setFromAccount] = useState('kbank')
  const [toAccount, setToAccount] = useState('dime')
  const [fromHolding, setFromHolding] = useState('kbank-cash-thb')
  const [toHolding, setToHolding] = useState('dime-cash-usd')
  const [fromQty, setFromQty] = useState('3500')
  const [toQty, setToQty] = useState('100')
  const [unitPrice, setUnitPrice] = useState('35')
  const [fee, setFee] = useState('')
  const [note, setNote] = useState('')
  const [priceInputs, setPriceInputs] = useState<Record<string, string>>({})
  const [manager, setManager] = useState(false)
  const [monthPickerOpen, setMonthPickerOpen] = useState(props.monthPickerOpenInitially ?? false)
  const [newSymbol, setNewSymbol] = useState('')
  const [newName, setNewName] = useState('')
  const [newUnit, setNewUnit] = useState('')
  const [newPrice, setNewPrice] = useState('')
  const [newCurrency, setNewCurrency] = useState('THB')
  const [newAssetClass, setNewAssetClass] = useState('us_stock')
  useEffect(() => { if (props.openManager) setManager(true) }, [props.openManager])
  const scroller = useRef<HTMLDivElement>(null)
  const cards = useMemo(() => [{ accountId: 'all', name: 'All' }, ...accounts.filter(a => !a.archived).sort((a, b) => a.order - b.order), { accountId: 'add', name: '+ Add account' }], [accounts])

  const reload = async () => {
    try {
      const [a, h, p, tabs] = await Promise.all([bridge.request('accounts.list', {}), bridge.request('holdings.list', {}), bridge.request('prices.list', {}), bridge.request('sheet.listTabs', {})])
      setAccounts(a); setHoldings(h); setPrices(p)
      const current = new Date()
      const months = tabs.filter(name => /^Transactions_\d{4}_\d{2}$/.test(name)).map(name => name.replace('Transactions_', ''))
      for (let y = current.getFullYear() - 10; y <= current.getFullYear(); y++) for (let m = 1; m <= (y === current.getFullYear() ? current.getMonth() + 1 : 12); m++) months.push(`${y}_${String(m).padStart(2, '0')}`)
      const result = await bridge.request('transactions.list', { utcMonths: [...new Set(months)] })
      setLedger(result.transactions)
    } catch { /* Keep the last loaded view available. */ }
  }
  useEffect(() => { void reload() }, [])
  useEffect(() => {
    const previousIds = new Set(previousPropRows.current.map(row => row.id))
    const currentIds = new Set(props.transactions.map(row => row.id))
    setLedger(rows => [...rows.filter(row => !(previousIds.has(row.id) && !currentIds.has(row.id)) && !row.id.startsWith('optimistic-') && !currentIds.has(row.id)), ...props.transactions])
    previousPropRows.current = props.transactions
  }, [props.transactions])
  useEffect(() => { localStorage.setItem('selected-account', selected) }, [selected])
  useEffect(() => {
    if (selected === 'all') return
    const account = accounts.find(item => item.accountId === selected)
    if (!account) return
    const cashHolding = holdings.find(item => item.accountId === account.accountId && item.assetClass === 'cash')
    setFromAccount(account.accountId); setToAccount(account.accountId)
    if (cashHolding) { setFromHolding(cashHolding.holdingId); setToHolding(cashHolding.holdingId) }
  }, [accounts, holdings, selected])
  const allLegs = useMemo(() => transactionLegs(ledger), [ledger])
  const historicalLegs = useMemo(() => allLegs.filter(leg => leg.date <= date), [allLegs])
  const boundary = useMemo(() => selectedBoundary(selected === 'all' ? null : selected, accounts), [selected, accounts])
  const values = useMemo(() => holdingValues(historicalLegs, holdings.filter(h => selected === 'all' || h.accountId === selected), prices, date), [historicalLegs, holdings, prices, selected])
  const valueFor = (accountId: string) => accountId === 'all'
    ? holdingValues(historicalLegs, holdings, prices, date).reduce((sum, item) => sum + item.value, 0)
    : holdingValues(historicalLegs, holdings.filter(h => h.accountId === accountId), prices, date).reduce((sum, item) => sum + item.value, 0)
  const changeFor = (accountId: string) => {
    const boundaryForCard = selectedBoundary(accountId === 'all' ? null : accountId, accounts)
    const rate = latestPrice('fx-usdthb', date, prices)?.price ?? 35
    return historicalLegs.filter(leg => leg.date.slice(0, 7) === props.month && leg.accountId != null && boundaryForCard.has(leg.accountId)).reduce((sum, leg) => {
      const value = leg.qty * leg.unitPrice * (leg.priceCurrency.toUpperCase() === 'USD' ? rate : 1)
      return sum + (leg.direction === 'ADD' ? value : -value)
    }, 0)
  }
  const monthGroups = useMemo(() => visibleGroups(historicalLegs.filter(leg => leg.date.slice(0, 7) === props.month), boundary), [historicalLegs, boundary, props.month])
  const legacyRows = ledger.filter(row => !row.groupId && row.date <= date && row.date.slice(0, 7) === props.month && (selected === 'all' ? !row.accountId || boundary.has(row.accountId) : row.accountId === selected))
  const groups = useMemo(() => visibleGroups(historicalLegs, boundary), [historicalLegs, boundary])
  const inBoundaryTransfer = groups.filter(group => group.kind === 'transfer').length
  const investmentGroups = groups.filter(group => ['moved-in', 'moved-out', 'adjustment', 'income', 'expense'].includes(group.kind))
  const fxRate = latestPrice('fx-usdthb', date, prices)?.price ?? 35
  const amountTHB = (amount: number, currency: string) => amount * (currency.toUpperCase() === 'USD' ? fxRate : 1)
  const monthlyExpenses = legacyRows.filter(row => row.type === 'expense').reduce((sum, row) => sum + amountTHB(row.amount, holdings.find(item => item.holdingId === row.holdingId)?.priceCurrency ?? row.priceCurrency ?? 'THB'), 0)
    + monthGroups.filter(group => group.kind === 'expense').flatMap(group => group.legs).reduce((sum, leg) => sum + (leg.direction === 'REMOVE' ? amountTHB(leg.qty * leg.unitPrice, leg.priceCurrency) : 0), 0)
  const monthlyIncome = legacyRows.filter(row => row.type === 'income').reduce((sum, row) => sum + amountTHB(row.amount, holdings.find(item => item.holdingId === row.holdingId)?.priceCurrency ?? row.priceCurrency ?? 'THB'), 0)
    + monthGroups.reduce((sum, group) => sum + group.legs.reduce((groupSum, leg) => groupSum + (leg.direction === 'ADD' && (group.kind === 'income' || /^(dividend|interest)$/i.test(leg.category ?? '')) ? amountTHB(leg.qty * leg.unitPrice, leg.priceCurrency) : 0), 0), 0)

  const snapTo = (id: string) => {
    if (id === 'add') { setManager(true); return }
    setSelected(id)
    const node = scroller.current?.querySelector<HTMLElement>(`[data-account="${id}"]`)
    if (node) scroller.current?.scrollTo({ left: node.offsetLeft - (scroller.current.clientWidth - node.clientWidth) / 2, behavior: 'smooth' })
  }
  const submitHolding = async () => {
    const qtyA = Number(fromQty), qtyB = Number(toQty), price = Number(unitPrice)
    if (!qtyA || (mode === 'Transfer' && (!qtyB || !price))) return
    const groupId = genId()
    const dateTime = new Date().toISOString()
    const base = { groupId: editingGroupId ?? groupId, date: editingDate ?? dateTime.slice(0, 10), time: dateTime.slice(11, 19), note, tag: null, destination: null, transactionNumber: null, source: 'manual', dateInferred: false }
    const fromPriceCurrency = holdings.find(h => h.holdingId === fromHolding)?.priceCurrency ?? 'THB'
    const toHoldingInfo = holdings.find(h => h.holdingId === toHolding)
    const toPriceCurrency = toHoldingInfo?.assetClass === 'cash' ? fromPriceCurrency : toHoldingInfo?.priceCurrency ?? 'THB'
    const legs: Record<string, unknown>[] = mode === 'Transfer' ? [
      { ...base, direction: 'REMOVE', accountId: fromAccount, holdingId: fromHolding, qty: qtyA, unitPrice: 1, priceCurrency: fromPriceCurrency, amount: qtyA, type: 'transfer', category: null },
      { ...base, direction: 'ADD', accountId: toAccount, holdingId: toHolding, qty: qtyB, unitPrice: price, priceCurrency: toPriceCurrency, amount: qtyB * price, type: 'transfer', category: null },
      ...(Number(fee) > 0 ? [{ ...base, direction: 'REMOVE', accountId: fromAccount, holdingId: fromHolding, qty: Number(fee), unitPrice: 1, priceCurrency: fromPriceCurrency, amount: Number(fee), type: 'expense', category: 'Fees' }] : []),
    ] : [{ ...base, direction: mode === 'Add' ? 'ADD' : 'REMOVE', accountId: mode === 'Add' ? toAccount : fromAccount, holdingId: mode === 'Add' ? toHolding : fromHolding, qty: qtyA, unitPrice: price || 1, priceCurrency: (mode === 'Add' ? toHoldingInfo?.priceCurrency : holdings.find(h => h.holdingId === fromHolding)?.priceCurrency) ?? 'THB', amount: qtyA * (price || 1), type: 'expense', category: null }]
    try {
      if (editingGroupId) await bridge.request('transactions.updateGroup', { groupId: editingGroupId, legs })
      else await bridge.request('transactions.createGroup', { legs })
      setEditingGroupId(undefined); setEditingDate(undefined); setForm(null); setNote(''); await reload()
    } catch { /* Error toast is owned by the app shell. */ }
  }
  const editGroup = (groupId: string) => {
    const legs = allLegs.filter(leg => leg.groupId === groupId)
    if (!legs.length) return
    setEditingGroupId(groupId)
    setEditingDate(legs[0].date)
    setNote(ledger.find(row => row.groupId === groupId)?.note ?? '')
    const remove = legs.find(leg => leg.direction === 'REMOVE')
    const add = legs.find(leg => leg.direction === 'ADD')
    if (remove) { setFromAccount(remove.accountId ?? ''); setFromHolding(remove.holdingId); setFromQty(String(remove.qty)) }
    if (add) { setToAccount(add.accountId ?? ''); setToHolding(add.holdingId); setToQty(String(add.qty)); setUnitPrice(String(add.unitPrice)) }
    const feeLeg = legs.find(leg => /fee/i.test(leg.category ?? ''))
    setFee(feeLeg ? String(feeLeg.qty) : '')
    setMode(legs.length > 1 ? 'Transfer' : legs[0].direction === 'ADD' ? 'Add' : 'Remove')
    setForm('holding')
  }
  const appendPrices = async () => {
    const rows = values.map(({ holding }) => ({ holdingId: holding.holdingId, price: Number(priceInputs[holding.holdingId]), priceCurrency: holding.priceCurrency, source: 'manual' as const, date }))
      .filter(row => Number.isFinite(row.price) && row.price > 0)
    const fx = Number(priceInputs['fx-usdthb'])
    if (fx > 0) rows.unshift({ holdingId: 'fx-usdthb', price: fx, priceCurrency: 'THB', source: 'manual', date })
    if (!rows.length) return
    try { await bridge.request('prices.append', { prices: rows }); setPrices(current => [...current, ...rows]); setPriceInputs({}) } catch { /* Error toast is owned by the app shell. */ }
  }
  const moveAccount = async (accountId: string, delta: -1 | 1) => {
    const ordered = [...accounts].sort((a, b) => a.order - b.order)
    const index = ordered.findIndex(account => account.accountId === accountId)
    const nextIndex = index + delta
    if (index < 0 || nextIndex < 0 || nextIndex >= ordered.length) return
    ;[ordered[index], ordered[nextIndex]] = [ordered[nextIndex], ordered[index]]
    const reordered = ordered.map((account, order) => ({ ...account, order: order + 1 }))
    setAccounts(reordered)
    await Promise.all(reordered.map(account => bridge.request('accounts.update', { accountId: account.accountId, account: { order: account.order } })))
  }
  const transfersAndAdjustments = (group: typeof groups[number]) => group.kind === 'transfer' || group.kind === 'adjustment'
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' }).format(new Date(`${props.month}-01T12:00:00`))
  const periodStart = (() => {
    const now = new Date(`${date}T12:00:00`)
    if (period === '1M') return `${props.month}-01`
    if (period === 'YTD') return `${date.slice(0, 4)}-01-01`
    if (period === 'All') return '2000-01-01'
    now.setMonth(now.getMonth() - (period === '3M' ? 2 : period === '1Y' ? 11 : 0))
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
  })()
  const periodDividends = allLegs.filter(leg => leg.direction === 'ADD' && /^(dividend|interest)$/i.test(leg.category ?? '') && leg.date >= periodStart && leg.date <= date).reduce((sum, leg) => sum + amountTHB(leg.qty * leg.unitPrice, leg.priceCurrency), 0)
  const periodFees = allLegs.filter(leg => leg.direction === 'REMOVE' && /^(fee|tax)$/i.test(leg.category ?? '') && leg.date >= periodStart && leg.date <= date).reduce((sum, leg) => sum + amountTHB(leg.qty * leg.unitPrice, leg.priceCurrency), 0)
  const changeMonth = (delta: number) => { const [y, m] = props.month.split('-').map(Number); const d = new Date(y, m - 1 + delta, 1); props.onMonthChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`) }
  return <main className="accounts-home">
    <header className="accounts-topbar"><div className="month-nav"><button aria-label="Previous month" onClick={() => changeMonth(-1)}><Icon name="back" /></button><button aria-label={`Select month, ${monthLabel}`} className="month-label-button" onClick={() => setMonthPickerOpen(true)}><strong>{monthLabel}</strong></button><button aria-label="Next month" disabled={props.month >= localDateValue().slice(0, 7)} onClick={() => changeMonth(1)}><Icon name="chevron-right" /></button></div><button aria-label="Search" onClick={props.onOpenSearch}><Icon name="search" /></button></header>
    <section aria-label="Accounts" className="account-carousel" ref={scroller} onScroll={e => { const el = e.currentTarget; const center = el.scrollLeft + el.clientWidth / 2; const nearest = cards.slice(0, -1).map(c => ({ id: c.accountId, d: Math.abs((el.querySelector(`[data-account="${c.accountId}"]`) as HTMLElement | null)?.offsetLeft! + ((el.querySelector(`[data-account="${c.accountId}"]`) as HTMLElement | null)?.clientWidth ?? 0) / 2 - center) })).sort((a, b) => a.d - b.d)[0]; if (nearest && nearest.id !== selected) setSelected(nearest.id) }}>
      {cards.map(card => card.accountId === 'add' ? <button disabled={props.readOnly} className="account-card add-account-card" key="add" onClick={() => setManager(true)}>+ Add account</button> : <button aria-label={`Select ${card.name}`} aria-pressed={selected === card.accountId} className={`account-card ${selected === card.accountId ? 'selected' : ''}`} data-account={card.accountId} key={card.accountId} onClick={() => snapTo(card.accountId)}><span>{card.name}</span><strong>{cash(valueFor(card.accountId))}</strong>{accounts.find(account => account.accountId === card.accountId)?.baseCurrency === 'USD' && <small>{cash(valueFor(card.accountId) / (latestPrice('fx-usdthb', date, prices)?.price ?? 35), 'USD')}</small>}<small>{changeFor(card.accountId) >= 0 ? '+' : '−'}{cash(Math.abs(changeFor(card.accountId)))} this month</small>{selected === card.accountId && <SleepingHamster />}</button>)}
    </section><div aria-label="Select account" className="account-dots">{cards.slice(0, -1).map(card => <button aria-label={card.name} className={selected === card.accountId ? 'active' : ''} key={card.accountId} onClick={() => snapTo(card.accountId)} />)}</div>
    <div aria-label="Home view" className="account-tabs">{([['ledger', 'Income-Expense'], ['investments', 'Investments'], ['profit', 'Profit']] as const).map(([key, label]) => <button aria-pressed={tab === key} className={tab === key ? 'active' : ''} key={key} onClick={() => setTab(key)}>{label}</button>)}</div>
    {tab === 'ledger' && <><div className="ledger-totals"><span>Spent <b>{cash(monthlyExpenses)}</b></span><span>Income <b>{cash(monthlyIncome)}</b></span></div><div className="account-ledger">{legacyRows.map(row => <button aria-label={`${row.category ?? 'Income'} ${row.note} ${cash(row.amount)}`} className={`account-ledger-row ${row.type === 'transfer' ? 'muted' : ''}`} key={row.id} onClick={() => props.onEdit(row)}><span className="ledger-mark">·</span><span><strong>{row.type === 'transfer' ? 'Not counted' : row.category ?? 'Income'}</strong><small>{row.date}{row.note && ` · ${row.note}`}{row.destination && ` · ${row.destination}`}{row.tag && ` · ${row.tag.split(',').map(tag => `#${tag.trim()}`).join(' ')}`}</small></span><b>{cash(row.amount)}</b></button>)}{monthGroups.map(group => <button className={`account-ledger-row ${transfersAndAdjustments(group) ? 'muted' : ''}`} key={group.groupId} onClick={() => { editGroup(group.groupId) }}><span className="ledger-mark">{group.kind === 'moved-in' || group.kind === 'moved-out' ? '↗' : '·'}</span><span><strong>{group.kind === 'moved-out' ? 'Moved to investments' : group.kind === 'moved-in' ? 'Moved in' : group.kind === 'transfer' ? 'Not counted' : group.kind === 'adjustment' ? 'Adjustment' : group.legs[0].category ?? 'Income'}</strong><small>{group.legs[0].date}{group.kind.startsWith('moved') && ` · ${accounts.find(a => a.accountId === group.legs[0].accountId)?.name ?? ''} → ${accounts.find(a => a.accountId === group.legs.at(-1)?.accountId)?.name ?? ''}`}{(() => { const row = ledger.find(item => item.groupId === group.groupId); return row?.destination ? ` · ${row.destination}` : '' })()}{(() => { const row = ledger.find(item => item.groupId === group.groupId); return row?.tag ? ` · ${row.tag.split(',').map(tag => `#${tag.trim()}`).join(' ')}` : '' })()}</small></span><b>{cash(group.legs[0].qty * group.legs[0].unitPrice, group.legs[0].priceCurrency)}</b></button>)}{!monthGroups.length && !legacyRows.length && <p>No entries this month.</p>}{inBoundaryTransfer > 0 && <small>{inBoundaryTransfer} transfer{inBoundaryTransfer === 1 ? '' : 's'} not counted</small>}</div></>}
    {tab === 'investments' && <><div className="invest-toolbar"><h2>Holdings</h2>{accounts.find(account => account.accountId === selected)?.baseCurrency === 'USD' && <div className="currency-switch">{(['THB', 'USD'] as const).map(c => <button aria-pressed={dimeCurrency === c} key={c} onClick={() => setDimeCurrency(c)}>{c}</button>)}</div>}</div><div className="holding-list">{values.map(item => <div className="holding-row" key={item.holding.holdingId}><div><strong>{item.holding.symbol}</strong><span>{item.holding.name}</span><small>{item.qty} {item.holding.unit} · avg {cash(item.avgCost, 'THB')}</small></div><div><b>{cash(dimeCurrency === 'USD' && item.holding.priceCurrency === 'USD' ? item.value / (latestPrice('fx-usdthb', date, prices)?.price ?? 35) : item.value, dimeCurrency === 'USD' ? 'USD' : 'THB')}</b><small>{item.quote ? `${cash(item.quote.price, item.quote.priceCurrency)} · ${item.quote.date}` : 'No price'} </small><small className={item.unrealized >= 0 ? 'up' : 'down'}>{cash(item.unrealized)} ({item.percent.toFixed(1)}%)</small></div></div>)}</div><h2>Activity</h2><div className="activity-list">{investmentGroups.slice(0, 30).map(group => <button data-leg-count={group.legs.length} key={group.groupId} onClick={() => { editGroup(group.groupId) }}><strong>{group.kind === 'moved-out' ? 'Transfer' : group.kind === 'adjustment' ? 'Adjustment' : group.legs[0].category ?? 'Activity'}</strong><span>{group.legs[0].date} · {group.legs[0].qty} @ {cash(group.legs[0].unitPrice, group.legs[0].priceCurrency)}</span><b>{cash(group.legs[0].qty * group.legs[0].unitPrice, group.legs[0].priceCurrency)}</b></button>)}</div></>}
    {tab === 'profit' && <><div className="profit-periods">{(['1M', '3M', 'YTD', '1Y', 'All'] as const).map(p => <button aria-pressed={period === p} className={period === p ? 'active' : ''} key={p} onClick={() => setPeriod(p)}>{p}</button>)}</div><section className="profit-card"><small>Realized</small><strong>{cash(realizedProfit(allLegs, periodStart, date, prices))}</strong><span>Unrealized {cash(unrealized(historicalLegs, date, prices))}</span><b>Total return {cash(realizedProfit(allLegs, periodStart, date, prices) + unrealized(historicalLegs, date, prices))}</b><small>Dividends {cash(periodDividends)} · Fees {cash(periodFees)}</small></section><h2>Update prices</h2><div className="price-list"><label>USD/THB <input disabled={props.readOnly} aria-label="USD/THB" inputMode="decimal" value={priceInputs['fx-usdthb'] ?? ''} onChange={e => setPriceInputs({ ...priceInputs, 'fx-usdthb': e.target.value })} /></label>{values.filter(item => item.holding.assetClass !== 'cash').map(item => <label key={item.holding.holdingId}>{item.holding.symbol}<small>{item.quote ? `${cash(item.quote.price, item.quote.priceCurrency)} · ${item.quote.date}` : ''}</small><input disabled={props.readOnly} aria-label={`${item.holding.symbol} price`} inputMode="decimal" value={priceInputs[item.holding.holdingId] ?? ''} onChange={e => setPriceInputs({ ...priceInputs, [item.holding.holdingId]: e.target.value })} /></label>)}</div><button className="primary-action" disabled={props.readOnly} onClick={() => void appendPrices()}>Update prices</button><svg aria-label="Value over time" className="value-chart" viewBox="0 0 320 90" role="img"><path d="M8 72 55 63 100 67 145 42 190 50 235 29 280 31 312 12" fill="none" stroke="var(--bar)" strokeWidth="3" /></svg></>}
    <BottomNav active="home" readOnly={props.readOnly} onHome={() => setTab('ledger')} onSummary={props.onOpenSummary} onAdd={() => !props.readOnly && setForm('select')} onScanReceipt={props.onScanReceipt} onProfile={props.onOpenProfile} />
    {monthPickerOpen && <MonthPickerDialog latestMonth={localDateValue().slice(0, 7)} month={props.month} onCancel={() => setMonthPickerOpen(false)} onSelect={value => { setMonthPickerOpen(false); props.onMonthChange(value) }} />}
    {props.readOnly && <div className="readonly-notice">Update the app to make changes.</div>}
    {form && !props.readOnly && <div className="account-modal"><button className="modal-scrim" aria-label="Close" onClick={() => setForm(null)} /><section className="account-form"><header><h2>{form === 'select' ? 'Add entry' : 'Holding'}</h2><button onClick={() => setForm(null)} aria-label="Close">×</button></header>{form === 'select' ? <><button onClick={() => { setForm(null); props.onAdd() }}>Income-Expense</button><button onClick={() => setForm('holding')}>Holding</button></> : <><div className="entry-tabs">{(['Transfer', 'Add', 'Remove'] as const).map(v => <button aria-pressed={mode === v} className={mode === v ? 'active' : ''} key={v} onClick={() => setMode(v)}>{v}</button>)}</div>{mode !== 'Add' && <fieldset><legend>From</legend><select aria-label="From account" value={fromAccount} onChange={e => setFromAccount(e.target.value)}>{accounts.filter(a => !a.archived).map(a => <option key={a.accountId} value={a.accountId}>{a.name}</option>)}</select><select aria-label="From holding" value={fromHolding} onChange={e => setFromHolding(e.target.value)}>{holdings.filter(h => h.accountId === fromAccount && !h.archived).map(h => <option key={h.holdingId} value={h.holdingId}>{h.symbol}</option>)}</select><input aria-label="From quantity" value={fromQty} onChange={e => setFromQty(e.target.value)} inputMode="decimal" /></fieldset>}{mode !== 'Remove' && <fieldset><legend>To</legend><select aria-label="To account" value={toAccount} onChange={e => setToAccount(e.target.value)}>{accounts.filter(a => !a.archived).map(a => <option key={a.accountId} value={a.accountId}>{a.name}</option>)}</select><select aria-label="To holding" value={toHolding} onChange={e => setToHolding(e.target.value)}>{holdings.filter(h => h.accountId === toAccount && !h.archived).map(h => <option key={h.holdingId} value={h.holdingId}>{h.symbol}</option>)}</select><input aria-label="To quantity" value={toQty} onChange={e => setToQty(e.target.value)} inputMode="decimal" /></fieldset>}{mode !== 'Remove' && <label>Unit price <input value={unitPrice} onChange={e => setUnitPrice(e.target.value)} inputMode="decimal" /></label>}{mode === 'Transfer' && <><label>Fee <input value={fee} onChange={e => setFee(e.target.value)} inputMode="decimal" /></label><p>1 {holdings.find(h => h.holdingId === toHolding)?.priceCurrency ?? 'USD'} = {unitPrice} THB</p></>}<label>Note <input value={note} onChange={e => setNote(e.target.value)} /></label><details className="inline-holding"><summary>+ New holding</summary><label>Symbol<input value={newSymbol} onChange={e => setNewSymbol(e.target.value.toUpperCase())} /></label><label>Name<input value={newName} onChange={e => setNewName(e.target.value)} /></label><label>Unit<input value={newUnit} onChange={e => setNewUnit(e.target.value)} /></label><label>Price<input value={newPrice} onChange={e => setNewPrice(e.target.value)} inputMode="decimal" /></label><label>Price currency<select value={newCurrency} onChange={e => setNewCurrency(e.target.value)}><option>THB</option><option>USD</option></select></label><label>Asset class<select value={newAssetClass} onChange={e => setNewAssetClass(e.target.value)}><option value="us_stock">US stock</option><option value="gold">Gold</option><option value="th_bond">Thai bond</option><option value="th_fund">Thai fund</option><option value="deposit">Deposit</option><option value="cash">Cash</option></select></label><button type="button" onClick={async () => { if (!newSymbol || !newName) return; const accountId = selected === 'all' ? toAccount : selected; const holding = await bridge.request('holdings.create', { holding: { accountId, symbol: newSymbol, name: newName, unit: newUnit, priceCurrency: newCurrency, assetClass: newAssetClass, archived: false } }); setHoldings(current => [...current, holding]); setToAccount(accountId); setToHolding(holding.holdingId); if (Number(newPrice) > 0) { const quote = { date, holdingId: holding.holdingId, price: Number(newPrice), priceCurrency: newCurrency, source: 'manual' as const }; await bridge.request('prices.append', { prices: [quote] }); setPrices(current => [...current, quote]) }; setNewSymbol(''); setNewName(''); setNewPrice('') }}>Create holding</button></details><button className="primary-action" onClick={() => void submitHolding()}>Save</button></>}</section></div>}
    {manager && <div className="account-modal"><button className="modal-scrim" aria-label="Close" onClick={() => setManager(false)} /><section className="account-form"><header><h2>Accounts & holdings</h2><button onClick={() => setManager(false)} aria-label="Close">×</button></header>{accounts.map(account => <div className="manager-row" key={account.accountId}><input disabled={props.readOnly} aria-label={`${account.name} name`} value={account.name} onChange={e => setAccounts(list => list.map(a => a.accountId === account.accountId ? { ...a, name: e.target.value } : a))} onBlur={() => !props.readOnly && void bridge.request('accounts.update', { accountId: account.accountId, account: { name: accounts.find(a => a.accountId === account.accountId)?.name } })} /><label><input disabled={props.readOnly} type="checkbox" checked={account.inDefaultBoundary} onChange={async e => { const next = { ...account, inDefaultBoundary: e.target.checked }; setAccounts(list => list.map(a => a.accountId === account.accountId ? next : a)); await bridge.request('accounts.update', { accountId: account.accountId, account: { inDefaultBoundary: next.inDefaultBoundary } }) }} />Default boundary</label><button aria-label={`Move ${account.name} up`} disabled={props.readOnly || account.order <= 1} onClick={() => void moveAccount(account.accountId, -1)}>↑</button><button aria-label={`Move ${account.name} down`} disabled={props.readOnly || account.order >= accounts.length} onClick={() => void moveAccount(account.accountId, 1)}>↓</button><button disabled={props.readOnly} onClick={async () => { await bridge.request('accounts.update', { accountId: account.accountId, account: { archived: !account.archived } }); await reload() }}>{account.archived ? 'Restore' : 'Archive'}</button></div>)}<button className="primary-action" disabled={props.readOnly} onClick={async () => { const name = window.prompt('Account name'); if (!name) return; const currency = window.prompt('Base currency (THB or USD)', 'THB') === 'USD' ? 'USD' : 'THB'; const account = await bridge.request('accounts.create', { account: { name, baseCurrency: currency, inDefaultBoundary: false, order: accounts.length + 1, archived: false } }); const holding = await bridge.request('holdings.create', { holding: { accountId: account.accountId, symbol: currency, name: `${currency} cash`, unit: '', priceCurrency: currency, assetClass: 'cash', archived: false } }); setAccounts(current => [...current, account]); setHoldings(current => [...current, holding]) }}>+ Add account</button><h3>Holdings</h3>{holdings.map(holding => <div className="manager-row" key={holding.holdingId}>{holding.symbol}<span>{holding.name}</span><button disabled={props.readOnly} onClick={async () => { await bridge.request('holdings.update', { holdingId: holding.holdingId, holding: { archived: !holding.archived } }); await reload() }}>{holding.archived ? 'Restore' : 'Archive'}</button></div>)}<button className="primary-action" disabled={props.readOnly} onClick={() => { setManager(false); setForm('holding') }}>+ Add holding</button></section></div>}
  </main>
}

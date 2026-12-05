import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import bridge from '../bridge/client'
import type { Account, Holding, Price } from '../bridge/types'
import { latestPrice, realizedProfit, transferLabel, unrealized } from '../ledger/derived'
import type { Transaction } from '../transactions/model'
import type { ReportError } from '../ui/errorDetails'
import { localDateValue } from '../transactions/time'
import BottomNav from '../ui/BottomNav'
import Icon from '../ui/Icon'
import SleepingHamster from './SleepingHamster'
import MonthPickerDialog from '../month-picker/MonthPickerDialog'
import CategoryIcon from '../categories/CategoryIcon'
import { defaultCategoryDefinitions } from '../categories/defaultCategories'
import { holdingValues, monthValueChange, pickHoldingForAccount, selectedBoundary, transactionLegs, visibleGroups } from './ledger'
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
  onError?: ReportError
  openManager?: boolean
  readOnly?: boolean
  monthPickerOpenInitially?: boolean
}

const cash = (n: number, currency = 'THB') => `${currency === 'USD' ? '$' : '฿'}${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n)}`
const cashRate = (n: number, currency: string) => `${currency.toUpperCase() === 'USD' ? '$' : '฿'}${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`
const cashTwo = (n: number, currency: string) => `${currency.toUpperCase() === 'USD' ? '$' : '฿'}${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`
const signedCash = (n: number, currency = 'THB') => n >= 0 ? `+${cash(n, currency)}` : `−${cash(Math.abs(n), currency)}`
const quantity = (n: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(n)
const quantityUnit = (holding?: Holding) => holding?.assetClass === 'cash' ? holding.priceCurrency : holding?.unit || 'qty'
const dayLabel = (value: string) => { const today = localDateValue(); const yesterday = new Date(`${today}T12:00:00`); yesterday.setDate(yesterday.getDate() - 1); const yesterdayValue = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`; return value === today ? 'Today' : value === yesterdayValue ? 'Yesterday' : new Date(`${value}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' }) }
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
  const [fromQty, setFromQty] = useState('')
  const [toQty, setToQty] = useState('')
  const [quantityTouched, setQuantityTouched] = useState<Record<string, boolean>>({})
  const [saveAttempted, setSaveAttempted] = useState(false)
  const [unitPrice, setUnitPrice] = useState('')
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
  const [newHoldingSide, setNewHoldingSide] = useState<'from' | 'to'>('to')
  const [newHoldingOpen, setNewHoldingOpen] = useState(false)
  useEffect(() => { if (props.openManager) setManager(true) }, [props.openManager])
  const scroller = useRef<HTMLDivElement>(null)
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cards = useMemo(() => [
    ...(accounts.some(account => !account.archived) ? [{ accountId: 'all', name: 'All' }, ...accounts.filter(a => !a.archived).sort((a, b) => a.order - b.order)] : [{ accountId: 'empty', name: 'Set up accounts' }]),
    { accountId: 'add', name: '+ Add account' },
  ], [accounts])

  const reload = async () => {
    try {
      const [a, h, p, tabs] = await Promise.all([bridge.request('accounts.list', {}), bridge.request('holdings.list', {}), bridge.request('prices.list', {}), bridge.request('sheet.listTabs', {})])
      setAccounts(a); setHoldings(h); setPrices(p)
      const months = tabs.filter(name => /^Transactions_\d{4}_\d{2}$/.test(name)).map(name => name.replace('Transactions_', ''))
      // The native gateway accepts at most 12 months per request.
      const chunks: string[][] = []
      for (let i = 0; i < months.length; i += 12) chunks.push(months.slice(i, i + 12))
      const results = await Promise.all(chunks.map(utcMonths => bridge.request('transactions.list', { utcMonths })))
      setLedger(results.flatMap(result => result.transactions))
    } catch (caught) { props.onError?.(caught, 'Could not load your accounts.') /* Keep the last loaded view available. */ }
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
    if (selected === 'all') {
      if (accounts.some(item => item.accountId === fromAccount)) setFromHolding(pickHoldingForAccount(fromAccount, fromHolding, holdings))
      if (accounts.some(item => item.accountId === toAccount)) setToHolding(pickHoldingForAccount(toAccount, toHolding, holdings))
      return
    }
    const account = accounts.find(item => item.accountId === selected)
    if (!account) return
    const cashHolding = pickHoldingForAccount(account.accountId, fromHolding, holdings)
    const otherAccount = accounts.filter(item => !item.archived && item.accountId !== account.accountId).sort((a, b) => Number(a.inDefaultBoundary) - Number(b.inDefaultBoundary) || a.order - b.order)[0]
    const otherCash = pickHoldingForAccount(otherAccount?.accountId ?? account.accountId, toHolding, holdings)
    setFromAccount(account.accountId); setToAccount(otherAccount?.accountId ?? account.accountId)
    setFromHolding(cashHolding); setToHolding(otherCash)
  }, [accounts, holdings, selected, fromAccount, toAccount, fromHolding, toHolding])
  const allLegs = useMemo(() => transactionLegs(ledger), [ledger])
  const historicalLegs = useMemo(() => allLegs.filter(leg => leg.date <= date), [allLegs])
  const boundary = useMemo(() => selectedBoundary(selected === 'all' ? null : selected, accounts), [selected, accounts])
  const values = useMemo(() => holdingValues(historicalLegs, holdings.filter(h => selected === 'all' || h.accountId === selected), prices, date), [historicalLegs, holdings, prices, selected])
  const valueFor = (accountId: string) => accountId === 'all'
    ? holdingValues(historicalLegs, holdings, prices, date).reduce((sum, item) => sum + item.value, 0)
    : holdingValues(historicalLegs, holdings.filter(h => h.accountId === accountId), prices, date).reduce((sum, item) => sum + item.value, 0)
  const changeFor = (accountId: string) => monthValueChange(accountId, date.slice(0, 7), holdings, allLegs, prices, date)
  const monthGroups = useMemo(() => visibleGroups(historicalLegs.filter(leg => !leg.groupId.startsWith('legacy-') && leg.date.slice(0, 7) === props.month), boundary), [historicalLegs, boundary, props.month])
  const legacyRows = ledger.filter(row => !row.groupId && row.date <= date && row.date.slice(0, 7) === props.month && (selected === 'all' ? boundary.has(row.accountId ?? 'kbank') : (row.accountId ?? 'kbank') === selected))
  const ledgerEntries = [
    ...legacyRows.map(row => ({ kind: 'legacy' as const, date: row.date, time: row.time ?? '', row })),
    ...monthGroups.map(group => ({ kind: 'group' as const, date: group.legs[0].date, time: ledger.find(row => row.groupId === group.groupId)?.time ?? '', group })),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time))
  const groups = useMemo(() => visibleGroups(historicalLegs, boundary), [historicalLegs, boundary])
  const inBoundaryTransfer = groups.filter(group => group.kind === 'transfer').length
  const allAccountIds = new Set(accounts.filter(account => !account.archived).map(account => account.accountId))
  const investmentGroups = visibleGroups(historicalLegs, allAccountIds).filter(group => {
    if (selected !== 'all' && !group.legs.some(leg => leg.accountId === selected)) return false
    return group.legs.some(leg => holdings.find(holding => holding.holdingId === leg.holdingId)?.assetClass !== 'cash')
      || (new Set(group.legs.map(leg => leg.accountId)).size > 1 && group.legs.some(leg => !accounts.find(account => account.accountId === leg.accountId)?.inDefaultBoundary))
      || group.legs.some(leg => /^(dividend|interest|fee|tax)$/i.test(leg.category ?? '') && !accounts.find(account => account.accountId === leg.accountId)?.inDefaultBoundary)
  })
  const profitValues = holdingValues(historicalLegs, holdings, prices, date)
  const fromHoldingInfo = holdings.find(holding => holding.holdingId === fromHolding)
  const toHoldingInfo = holdings.find(holding => holding.holdingId === toHolding)
  const fromIsCash = fromHoldingInfo?.assetClass === 'cash'
  const toIsCash = toHoldingInfo?.assetClass === 'cash'
  const fxNow = latestPrice('fx-usdthb', date, prices)?.price ?? 35
  const selectedQuote = latestPrice(toIsCash ? fromHolding : toHolding, date, prices, allLegs)
  const transferPrice = fromIsCash && toIsCash
    ? fromHoldingInfo?.priceCurrency === toHoldingInfo?.priceCurrency ? 1 : fromHoldingInfo?.priceCurrency === 'USD' ? 1 / fxNow : fxNow
    : selectedQuote?.price ?? Number(unitPrice)
  const positiveQty = (value: string) => Number.isFinite(Number(value)) && Number(value) > 0
  const validTransfer = positiveQty(fromQty) && positiveQty(toQty) && (fromAccount !== toAccount || fromHolding !== toHolding) && (fee === '' || Number(fee) >= 0) && Number.isFinite(transferPrice) && transferPrice > 0
  const validSingle = positiveQty(mode === 'Add' ? toQty : fromQty) && (unitPrice === '' || Number(unitPrice) > 0)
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
    const container = scroller.current
    if (node && container) {
      const left = container.scrollLeft + node.getBoundingClientRect().left - container.getBoundingClientRect().left - (container.clientWidth - node.clientWidth) / 2
      container.scrollTo({ left, behavior: 'smooth' })
    }
  }
  const selectCenteredCard = () => {
    const container = scroller.current
    if (!container) return
    const center = container.getBoundingClientRect().left + container.clientWidth / 2
    const nearest = [...container.querySelectorAll<HTMLElement>('[data-account]')].sort((a, b) => Math.abs(a.getBoundingClientRect().left + a.clientWidth / 2 - center) - Math.abs(b.getBoundingClientRect().left + b.clientWidth / 2 - center))[0]
    if (nearest?.dataset.account) setSelected(nearest.dataset.account)
  }
  const onCarouselScroll = () => {
    if (scrollTimer.current) clearTimeout(scrollTimer.current)
    scrollTimer.current = setTimeout(selectCenteredCard, 140)
  }
  const startHoldingEntry = () => {
    setMode('Transfer'); setFromQty(''); setToQty(''); setUnitPrice(''); setFee(''); setNote('')
    setEditingGroupId(undefined); setEditingDate(undefined); setNewHoldingOpen(false); setQuantityTouched({}); setSaveAttempted(false); setForm('holding')
  }
  useEffect(() => {
    const element = scroller.current
    if (!element) return
    element.addEventListener('scrollend', selectCenteredCard)
    return () => element.removeEventListener('scrollend', selectCenteredCard)
  }, [cards])
  const submitHolding = async () => {
    const qtyA = Number(fromQty), qtyB = Number(toQty), qty = mode === 'Add' ? qtyB : qtyA, price = mode === 'Transfer' ? transferPrice : Number(unitPrice) || 1
    setSaveAttempted(true)
    if (mode === 'Transfer' ? !validTransfer : !validSingle) return
    const groupId = genId()
    const dateTime = new Date().toISOString()
    const base = { groupId: editingGroupId ?? groupId, date: editingDate ?? dateTime.slice(0, 10), time: dateTime.slice(11, 19), note, tag: null, destination: null, transactionNumber: null, source: 'manual', dateInferred: false }
    const fromPriceCurrency = holdings.find(h => h.holdingId === fromHolding)?.priceCurrency ?? 'THB'
    const toPriceCurrency = toHoldingInfo?.assetClass === 'cash' ? fromPriceCurrency : toHoldingInfo?.priceCurrency ?? 'THB'
    const legs: Record<string, unknown>[] = mode === 'Transfer' ? [
      { ...base, direction: 'REMOVE', accountId: fromAccount, holdingId: fromHolding, qty: qtyA, unitPrice: 1, priceCurrency: fromPriceCurrency, amount: qtyA, type: 'transfer', category: null },
      { ...base, direction: 'ADD', accountId: toAccount, holdingId: toHolding, qty: qtyB, unitPrice: price, priceCurrency: toPriceCurrency, amount: qtyB * price, type: 'transfer', category: null },
      ...(Number(fee) > 0 ? [{ ...base, direction: 'REMOVE', accountId: fromAccount, holdingId: fromHolding, qty: Number(fee), unitPrice: 1, priceCurrency: fromPriceCurrency, amount: Number(fee), type: 'expense', category: 'Fees' }] : []),
    ] : [{ ...base, direction: mode === 'Add' ? 'ADD' : 'REMOVE', accountId: mode === 'Add' ? toAccount : fromAccount, holdingId: mode === 'Add' ? toHolding : fromHolding, qty, unitPrice: price || 1, priceCurrency: (mode === 'Add' ? toHoldingInfo?.priceCurrency : fromHoldingInfo?.priceCurrency) ?? 'THB', amount: qty * (price || 1), type: 'expense', category: null }]
    if (!legs.every(leg => holdings.some(holding => holding.holdingId === leg.holdingId && holding.accountId === leg.accountId))) return
    try {
      if (editingGroupId) await bridge.request('transactions.updateGroup', { groupId: editingGroupId, legs })
      else await bridge.request('transactions.createGroup', { legs })
      setEditingGroupId(undefined); setEditingDate(undefined); setForm(null); setNote(''); await reload()
    } catch (caught) { props.onError?.(caught, 'Could not save.') }
  }
  const editGroup = (groupId: string) => {
    const legs = allLegs.filter(leg => leg.groupId === groupId)
    if (!legs.length) return
    setEditingGroupId(groupId)
    setEditingDate(legs[0].date)
    setNote(ledger.find(row => row.groupId === groupId)?.note ?? '')
    const remove = legs.find(leg => leg.direction === 'REMOVE')
    const add = legs.find(leg => leg.direction === 'ADD')
    if (remove) { const accountId = remove.accountId ?? ''; setFromAccount(accountId); setFromHolding(pickHoldingForAccount(accountId, remove.holdingId, holdings)); setFromQty(String(remove.qty)) }
    if (add) { const accountId = add.accountId ?? ''; setToAccount(accountId); setToHolding(pickHoldingForAccount(accountId, add.holdingId, holdings)); setToQty(String(add.qty)); setUnitPrice(String(add.unitPrice)) }
    const feeLeg = legs.find(leg => /fee/i.test(leg.category ?? ''))
    setFee(feeLeg ? String(feeLeg.qty) : '')
    setMode(legs.length > 1 ? 'Transfer' : legs[0].direction === 'ADD' ? 'Add' : 'Remove')
    setForm('holding')
  }
  const appendPrices = async () => {
    const rows = profitValues.map(({ holding }) => ({ holdingId: holding.holdingId, price: Number(priceInputs[holding.holdingId]), priceCurrency: holding.priceCurrency, source: 'manual' as const, date }))
      .filter(row => Number.isFinite(row.price) && row.price > 0)
    const fx = Number(priceInputs['fx-usdthb'])
    if (fx > 0) rows.unshift({ holdingId: 'fx-usdthb', price: fx, priceCurrency: 'THB', source: 'manual', date })
    if (!rows.length) return
    try { await bridge.request('prices.append', { prices: rows }); setPrices(current => [...current, ...rows]); setPriceInputs({}) } catch (caught) { props.onError?.(caught, 'Could not save prices.') }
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
  const periodFees = allLegs.filter(leg => leg.direction === 'REMOVE' && /^(fees?|tax)$/i.test(leg.category ?? '') && leg.date >= periodStart && leg.date <= date).reduce((sum, leg) => sum + amountTHB(leg.qty * leg.unitPrice, leg.priceCurrency), 0)
  const changeMonth = (delta: number) => { const [y, m] = props.month.split('-').map(Number); const d = new Date(y, m - 1 + delta, 1); props.onMonthChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`) }
  const investmentLabel = (group: typeof investmentGroups[number]) => {
    const feeLeg = group.legs.find(leg => /^(fees?|tax)$/i.test(leg.category ?? ''))
    const dividend = group.legs.find(leg => leg.direction === 'ADD' && /^(dividend|interest)$/i.test(leg.category ?? ''))
    if (dividend) return `${dividend.category} ${ledger.find(row => row.groupId === group.groupId)?.note?.replace(/ dividend/i, '') || 'investment'} +${cashTwo(dividend.qty * dividend.unitPrice, dividend.priceCurrency)}${feeLeg ? ` · tax ${cashTwo(feeLeg.qty * feeLeg.unitPrice, feeLeg.priceCurrency)}` : ''}`
    const stockIn = group.legs.find(leg => leg.direction === 'ADD' && holdings.find(holding => holding.holdingId === leg.holdingId)?.assetClass !== 'cash')
    const stockOut = group.legs.find(leg => leg.direction === 'REMOVE' && holdings.find(holding => holding.holdingId === leg.holdingId)?.assetClass !== 'cash')
    const cashLeg = group.legs.find(leg => holdings.find(holding => holding.holdingId === leg.holdingId)?.assetClass === 'cash' && !/^(fee|tax)$/i.test(leg.category ?? ''))
    if (stockIn || stockOut) {
      const assetLeg = stockIn ?? stockOut!
      const action = transferLabel(stockIn ? 'cash' : 'asset', stockIn ? 'asset' : 'cash')
      return `${action} ${holdings.find(holding => holding.holdingId === assetLeg.holdingId)?.symbol ?? assetLeg.holdingId} ${assetLeg.qty} @ ${cash(assetLeg.unitPrice, assetLeg.priceCurrency)}${feeLeg ? ` · fee ${cash(feeLeg.qty * feeLeg.unitPrice, feeLeg.priceCurrency)}` : ''}`
    }
    const from = group.legs.find(leg => leg.direction === 'REMOVE' && !/^(fee|tax)$/i.test(leg.category ?? ''))
    const to = group.legs.find(leg => leg.direction === 'ADD' && !/^(fee|tax)$/i.test(leg.category ?? ''))
    if (from && to && from.accountId !== to.accountId) return `Transfer ${accounts.find(account => account.accountId === from.accountId)?.name ?? ''} ${cash(from.qty * from.unitPrice, from.priceCurrency)} → ${accounts.find(account => account.accountId === to.accountId)?.name ?? ''} ${cash(to.qty, holdings.find(holding => holding.holdingId === to.holdingId)?.priceCurrency)} (${to.unitPrice.toFixed(2)})`
    return `${group.kind === 'adjustment' ? 'Adjustment' : group.legs[0].category ?? 'Activity'}${cashLeg ? ` ${cashLeg.qty}` : ''}`
  }
  return <main className="accounts-home">
    <header className="accounts-topbar"><div className="month-nav"><button aria-label="Previous month" onClick={() => changeMonth(-1)}><Icon name="back" /></button><button aria-label={`Select month, ${monthLabel}`} className="month-label-button" onClick={() => setMonthPickerOpen(true)}><strong>{monthLabel}</strong></button><button aria-label="Next month" disabled={props.month >= localDateValue().slice(0, 7)} onClick={() => changeMonth(1)}><Icon name="chevron-right" /></button></div><button aria-label="Search" onClick={props.onOpenSearch}><Icon name="search" /></button></header>
    <section aria-label="Accounts" className="account-carousel" ref={scroller} onScroll={onCarouselScroll}>
      {cards.map(card => card.accountId === 'add' ? <button disabled={props.readOnly} className="account-card add-account-card" key="add" onClick={() => setManager(true)}><span>+ Add account</span></button> : card.accountId === 'empty' ? <button className="account-card empty-account-card" key="empty" onClick={() => setManager(true)}><span>Set up accounts</span><strong>Start with your accounts</strong><small>Your default accounts appear here after setup.</small></button> : <button aria-label={`Select ${card.name}`} aria-pressed={selected === card.accountId} className={`account-card ${selected === card.accountId ? 'selected' : ''}`} data-account={card.accountId} key={card.accountId} onClick={() => snapTo(card.accountId)}><span>{card.name}</span><strong>{cash(valueFor(card.accountId))}</strong>{accounts.find(account => account.accountId === card.accountId)?.baseCurrency === 'USD' && <small>{cash(valueFor(card.accountId) / (latestPrice('fx-usdthb', date, prices)?.price ?? 35), 'USD')}</small>}{changeFor(card.accountId) != null && <small>{changeFor(card.accountId)! >= 0 ? '+' : '−'}{cash(Math.abs(changeFor(card.accountId)!))} this month</small>}{selected === card.accountId && <SleepingHamster />}</button>)}
    </section><div aria-label="Select account" className="account-dots">{cards.slice(0, -1).map(card => <button aria-label={card.name} className={selected === card.accountId ? 'active' : ''} key={card.accountId} onClick={() => snapTo(card.accountId)} />)}</div>
    <div aria-label="Home view" className="account-tabs">{([['ledger', 'Income-Expense'], ['investments', 'Investments'], ['profit', 'Profit']] as const).map(([key, label]) => <button aria-pressed={tab === key} className={tab === key ? 'active' : ''} key={key} onClick={() => setTab(key)}>{label}</button>)}</div>
    {tab === 'ledger' && <><div className="ledger-totals"><span>Spent <b>{cash(monthlyExpenses)}</b></span><span>Income <b>{cash(monthlyIncome)}</b></span></div><div className="account-ledger">{ledgerEntries.map((entry, index) => <Fragment key={entry.kind === 'legacy' ? entry.row.id : entry.group.groupId}>{(index === 0 || ledgerEntries[index - 1].date !== entry.date) && <h3 className="ledger-day-header">{dayLabel(entry.date)}</h3>}{entry.kind === 'legacy' ? <button aria-label={`${entry.row.category ?? 'Income'} ${entry.row.note} ${cash(entry.row.amount)}`} className={`account-ledger-row ${entry.row.type === 'transfer' ? 'muted' : ''}`} onClick={() => props.onEdit(entry.row)}><span className="ledger-mark">{entry.row.type === 'transfer' ? '↔' : <CategoryIcon iconUrl={defaultCategoryDefinitions.find(item => item.name === entry.row.category)?.iconUrl ?? null} />}</span><span><strong>{entry.row.type === 'transfer' ? entry.row.destination ?? entry.row.note ?? entry.row.category ?? 'Transfer' : entry.row.category ?? 'Income'}</strong><small>{entry.row.type === 'transfer' ? 'Not counted' : entry.row.note || entry.row.category || 'Uncategorised'}{entry.row.destination && ` · ${entry.row.destination}`}{entry.row.tag && ` · ${entry.row.tag.split(',').map(tag => `#${tag.trim()}`).join(' ')}`}</small></span><b>{cash(entry.row.amount)}</b></button> : (() => { const group = entry.group; const first = group.legs[0]; const category = first.category; const row = ledger.find(item => item.groupId === group.groupId); return <button className={`account-ledger-row ${transfersAndAdjustments(group) ? 'muted' : ''}`} onClick={() => editGroup(group.groupId)}><span className={`ledger-mark ${group.kind.startsWith('moved') ? 'accent' : ''}`}>{group.kind === 'moved-in' || group.kind === 'moved-out' ? '↗' : group.kind === 'transfer' ? '↔' : group.kind === 'adjustment' ? '↕' : <CategoryIcon iconUrl={defaultCategoryDefinitions.find(item => item.name === category)?.iconUrl ?? null} />}</span><span><strong>{group.kind === 'moved-out' ? 'Moved to investments' : group.kind === 'moved-in' ? 'Moved in' : group.kind === 'transfer' ? (() => { const source = ledger.find(item => item.groupId === group.groupId); const fromName = accounts.find(account => account.accountId === group.legs.find(leg => leg.direction === 'REMOVE')?.accountId)?.name; const toName = accounts.find(account => account.accountId === group.legs.find(leg => leg.direction === 'ADD')?.accountId)?.name ?? source?.destination; return fromName && toName ? `${fromName} → ${toName}` : fromName ?? toName ?? source?.note ?? 'Transfer' })() : group.kind === 'adjustment' ? 'Adjustment' : category ?? 'Income'}</strong><small>{group.kind === 'transfer' ? 'Not counted' : row?.note || category || 'Uncategorised'}{group.kind.startsWith('moved') && ` · ${accounts.find(account => account.accountId === first.accountId)?.name ?? ''} → ${accounts.find(account => account.accountId === group.legs.at(-1)?.accountId)?.name ?? ''}`}{row?.destination && ` · ${row.destination}`}{row?.tag && ` · ${row.tag.split(',').map(tag => `#${tag.trim()}`).join(' ')}`}</small></span><b>{cash(first.qty * first.unitPrice, first.priceCurrency)}</b></button> })()}</Fragment>)}{!ledgerEntries.length && <p>No entries this month.</p>}{inBoundaryTransfer > 0 && <small>{inBoundaryTransfer} transfer{inBoundaryTransfer === 1 ? '' : 's'} not counted</small>}</div></>}
    {tab === 'investments' && <><div className="invest-toolbar"><h2>Holdings</h2>{accounts.find(account => account.accountId === selected)?.baseCurrency === 'USD' && <div className="currency-switch">{(['THB', 'USD'] as const).map(c => <button aria-pressed={dimeCurrency === c} key={c} onClick={() => setDimeCurrency(c)}>{c}</button>)}</div>}</div><div className="holding-list">{values.map(item => {
      const isCash = item.holding.assetClass === 'cash'
      const title = isCash ? `Cash ${item.holding.priceCurrency.toUpperCase()}` : item.holding.symbol
      const changeText = isCash && item.holding.priceCurrency.toUpperCase() === 'THB' ? null
        : isCash && item.avgCost <= 0 ? null
          : item.quote || isCash ? `${cash(item.unrealized)} · ${item.percent.toFixed(1)}%` : null
      const value = dimeCurrency === 'USD' && item.holding.priceCurrency === 'USD' ? item.value / (latestPrice('fx-usdthb', date, prices)?.price ?? 35) : item.value
      const valueCurrency = dimeCurrency === 'USD' && item.holding.priceCurrency === 'USD' ? 'USD' : 'THB'
      const averagePrice = item.avgCost
      const averageCurrency = 'THB'
      const changeAmount = signedCash(item.unrealized)
      const changePercent = `${item.percent >= 0 ? '+' : '−'}${Math.abs(item.percent).toFixed(1)}%`
      return <div className="holding-row" key={item.holding.holdingId}><span className={`ticker asset-${item.holding.assetClass}`}>{(isCash ? item.holding.priceCurrency : item.holding.symbol).slice(0, 4)}</span><div className="holding-copy"><strong>{isCash ? `${accounts.find(account => account.accountId === item.holding.accountId)?.name ?? item.holding.accountId} · ${title}` : title}</strong><small>{quantity(item.qty)} {item.holding.unit}{item.avgCost > 0 ? ` · avg ${cashTwo(averagePrice, averageCurrency)}` : ''}</small></div><div className="holding-number"><b>{cash(value, valueCurrency)}</b>{changeText ? <small className={item.unrealized >= 0 ? 'up' : 'down'}>{changeAmount} · {changePercent}</small> : !isCash && !item.quote ? <small className="no-price">No price yet</small> : null}{item.quote && !isCash && <small className="quote-line">{cash(item.quote.price, item.quote.priceCurrency)} · {item.quote.date.slice(8, 10)} {new Date(`${item.quote.date}T12:00:00`).toLocaleString('en-US', { month: 'short' })}</small>}</div></div>
    })}</div><h2>Activity</h2><div className="activity-list">{investmentGroups.slice(0, 30).map(group => <button data-leg-count={group.legs.length} key={group.groupId} onClick={() => editGroup(group.groupId)}><strong>{investmentLabel(group)}</strong><span>{group.legs[0].date}</span></button>)}</div></>}
    {tab === 'profit' && <><div className="profit-periods">{(['1M', '3M', 'YTD', '1Y', 'All'] as const).map(p => <button aria-pressed={period === p} className={period === p ? 'active' : ''} key={p} onClick={() => setPeriod(p)}>{p}</button>)}</div><section className="profit-card"><small>Realized</small><strong>{cash(realizedProfit(allLegs, periodStart, date, prices))}</strong><span>Unrealized {cash(unrealized(historicalLegs, date, prices))}</span><b>Total return {cash(realizedProfit(allLegs, periodStart, date, prices) + unrealized(historicalLegs, date, prices))}</b><small>Dividends {cash(periodDividends)} · Fees {cash(periodFees)}</small></section><h2>Update prices</h2><div className="price-list"><label>USD/THB <small>{(() => { const quote = latestPrice('fx-usdthb', date, prices); return quote ? `${cash(quote.price)} · ${quote.date}` : 'No price yet' })()}</small><input disabled={props.readOnly} aria-label="USD/THB" placeholder={String(latestPrice('fx-usdthb', date, prices)?.price ?? '')} inputMode="decimal" value={priceInputs['fx-usdthb'] ?? ''} onChange={e => setPriceInputs({ ...priceInputs, 'fx-usdthb': e.target.value })} /></label>{profitValues.filter(item => item.holding.assetClass !== 'cash').map(item => <label key={item.holding.holdingId}>{item.holding.symbol}<small>{item.quote ? `${cash(item.quote.price, item.quote.priceCurrency)} · ${item.quote.date}` : 'No price yet'}</small><input disabled={props.readOnly} aria-label={`${item.holding.symbol} price`} placeholder={String(item.quote?.price ?? '')} inputMode="decimal" value={priceInputs[item.holding.holdingId] ?? ''} onChange={e => setPriceInputs({ ...priceInputs, [item.holding.holdingId]: e.target.value })} /></label>)}</div><button className="primary-action" disabled={props.readOnly || !Object.values(priceInputs).some(value => value.trim() !== '')} onClick={() => void appendPrices()}>Update prices</button><svg aria-label="Value over time" className="value-chart" viewBox="0 0 320 90" role="img"><path d="M8 72 55 63 100 67 145 42 190 50 235 29 280 31 312 12" fill="none" stroke="var(--bar)" strokeWidth="3" /></svg></>}
    <BottomNav active="home" readOnly={props.readOnly} onHome={() => setTab('ledger')} onSummary={props.onOpenSummary} onAdd={() => !props.readOnly && setForm('select')} onScanReceipt={props.onScanReceipt} onProfile={props.onOpenProfile} />
    {monthPickerOpen && <MonthPickerDialog latestMonth={localDateValue().slice(0, 7)} month={props.month} onCancel={() => setMonthPickerOpen(false)} onSelect={value => { setMonthPickerOpen(false); props.onMonthChange(value) }} />}
    {props.readOnly && <div className="readonly-notice">Update the app to make changes.</div>}
    {form && !props.readOnly && <div className="account-modal"><button className="modal-scrim" aria-label="Close" onClick={() => setForm(null)} /><section className="account-form"><header><h2>{form === 'select' ? 'Add entry' : 'Move holdings'}</h2><button onClick={() => setForm(null)} aria-label="Close">×</button></header>{form === 'select' ? <><button onClick={() => { setForm(null); props.onAdd() }}>Income-Expense</button><button onClick={startHoldingEntry}>Holding</button></> : <><div className="entry-tabs">{(['Transfer', 'Add', 'Remove'] as const).map(value => <button aria-pressed={mode === value} className={mode === value ? 'active' : ''} key={value} onClick={() => { setMode(value); const accountId = selected === 'all' ? fromAccount : selected; if (value === 'Add') { setToAccount(accountId); setToHolding(pickHoldingForAccount(accountId, toHolding, holdings)) } else if (value === 'Remove') { setFromAccount(accountId); setFromHolding(pickHoldingForAccount(accountId, fromHolding, holdings)) } else { setFromHolding(pickHoldingForAccount(fromAccount, fromHolding, holdings)); setToHolding(pickHoldingForAccount(toAccount, toHolding, holdings)) } }}>{value}</button>)}</div>
      {mode === 'Transfer' ? <><fieldset className="move-panel"><legend>From</legend><select aria-label="From account" value={fromAccount} onChange={event => { const accountId = event.target.value; setFromAccount(accountId); setFromHolding(pickHoldingForAccount(accountId, fromHolding, holdings)) }}>{accounts.filter(account => !account.archived).map(account => <option key={account.accountId} value={account.accountId}>{account.name}</option>)}</select><select aria-label="From holding" value={fromHolding} onChange={event => { if (event.target.value === '__new__') { setNewHoldingSide('from'); setNewHoldingOpen(true) } else setFromHolding(event.target.value) }}>{holdings.filter(holding => holding.accountId === fromAccount && !holding.archived).map(holding => <option key={holding.holdingId} value={holding.holdingId}>{holding.assetClass === 'cash' ? `Cash ${holding.priceCurrency}` : holding.symbol}</option>)}<option value="__new__">+ New holding…</option></select><div className="quantity-line"><input aria-label="From quantity" value={fromQty} onChange={event => { setFromQty(event.target.value); setQuantityTouched(current => ({ ...current, from: true })) }} inputMode="decimal" placeholder="0" /><span>{quantityUnit(fromHoldingInfo)}</span></div>{(saveAttempted || quantityTouched.from) && !positiveQty(fromQty) && <small className="form-error">Enter a quantity</small>}</fieldset><div className="swap-wrap"><button className="swap-button" aria-label="Swap accounts" onClick={() => { setFromAccount(toAccount); setToAccount(fromAccount); setFromHolding(pickHoldingForAccount(toAccount, toHolding, holdings)); setToHolding(pickHoldingForAccount(fromAccount, fromHolding, holdings)); setFromQty(toQty); setToQty(fromQty) }}>⇅</button></div><fieldset className="move-panel"><legend>To</legend><select aria-label="To account" value={toAccount} onChange={event => { const accountId = event.target.value; setToAccount(accountId); setToHolding(pickHoldingForAccount(accountId, toHolding, holdings)) }}>{accounts.filter(account => !account.archived).map(account => <option key={account.accountId} value={account.accountId}>{account.name}</option>)}</select><select aria-label="To holding" value={toHolding} onChange={event => { if (event.target.value === '__new__') { setNewHoldingSide('to'); setNewHoldingOpen(true) } else setToHolding(event.target.value) }}>{holdings.filter(holding => holding.accountId === toAccount && !holding.archived).map(holding => <option key={holding.holdingId} value={holding.holdingId}>{holding.assetClass === 'cash' ? `Cash ${holding.priceCurrency}` : holding.symbol}</option>)}<option value="__new__">+ New holding…</option></select><div className="quantity-line"><input aria-label="To quantity" value={toQty} onChange={event => { setToQty(event.target.value); setQuantityTouched(current => ({ ...current, to: true })) }} inputMode="decimal" placeholder="0" /><span>{quantityUnit(toHoldingInfo)}</span></div>{(saveAttempted || quantityTouched.to) && !positiveQty(toQty) && <small className="form-error">Enter a quantity</small>}</fieldset>
      {fromIsCash && toIsCash && fromHoldingInfo?.priceCurrency !== toHoldingInfo?.priceCurrency ? <p className="rate-line">1 USD = {fxNow.toFixed(2)} THB</p> : !fromIsCash || !toIsCash ? <p className="rate-line">{(toIsCash ? fromHoldingInfo : toHoldingInfo)?.symbol} @ {cashRate(transferPrice, (toIsCash ? fromHoldingInfo : toHoldingInfo)?.priceCurrency ?? 'THB')}</p> : null}{fromAccount === toAccount && fromHolding === toHolding && <small className="form-error">Choose another holding or account</small>}{transferPrice <= 0 && <small className="form-error">Price unavailable</small>}{fee !== '' && Number(fee) < 0 && <small className="form-error">Enter a positive fee</small>}<label>Fee ({fromHoldingInfo?.priceCurrency ?? 'THB'})<input aria-label={`Fee (${fromHoldingInfo?.priceCurrency ?? 'THB'})`} value={fee} onChange={event => setFee(event.target.value)} inputMode="decimal" /></label></> : <fieldset className="move-panel"><legend>{mode === 'Add' ? 'Add to' : 'Remove from'}</legend><select aria-label={`${mode} account`} value={mode === 'Add' ? toAccount : fromAccount} onChange={event => { const accountId = event.target.value; if (mode === 'Add') { setToAccount(accountId); setToHolding(pickHoldingForAccount(accountId, toHolding, holdings)) } else { setFromAccount(accountId); setFromHolding(pickHoldingForAccount(accountId, fromHolding, holdings)) } }}>{accounts.filter(account => !account.archived).map(account => <option key={account.accountId} value={account.accountId}>{account.name}</option>)}</select><select aria-label={`${mode} holding`} value={mode === 'Add' ? toHolding : fromHolding} onChange={event => { if (event.target.value === '__new__') { setNewHoldingSide(mode === 'Add' ? 'to' : 'from'); setNewHoldingOpen(true) } else mode === 'Add' ? setToHolding(event.target.value) : setFromHolding(event.target.value) }}>{holdings.filter(holding => holding.accountId === (mode === 'Add' ? toAccount : fromAccount) && !holding.archived).map(holding => <option key={holding.holdingId} value={holding.holdingId}>{holding.assetClass === 'cash' ? `Cash ${holding.priceCurrency}` : holding.symbol}</option>)}<option value="__new__">+ New holding…</option></select><div className="quantity-line"><input aria-label={`${mode} quantity`} value={mode === 'Add' ? toQty : fromQty} onChange={event => { if (mode === 'Add') { setToQty(event.target.value); setQuantityTouched(current => ({ ...current, to: true })) } else { setFromQty(event.target.value); setQuantityTouched(current => ({ ...current, from: true })) } }} inputMode="decimal" placeholder="0" /><span>{quantityUnit(mode === 'Add' ? toHoldingInfo : fromHoldingInfo)}</span></div>{(saveAttempted || quantityTouched[mode === 'Add' ? 'to' : 'from']) && !positiveQty(mode === 'Add' ? toQty : fromQty) && <small className="form-error">Enter a quantity</small>}<label>Unit price (optional)<input aria-label="Unit price" value={unitPrice} onChange={event => setUnitPrice(event.target.value)} inputMode="decimal" /></label></fieldset>}
      {newHoldingOpen && <section className="new-holding-fields"><strong>New holding</strong><label>Symbol<input value={newSymbol} onChange={event => setNewSymbol(event.target.value.toUpperCase())} /></label><label>Name<input value={newName} onChange={event => setNewName(event.target.value)} /></label><label>Unit<input value={newUnit} onChange={event => setNewUnit(event.target.value)} /></label><label>Price<input value={newPrice} onChange={event => setNewPrice(event.target.value)} inputMode="decimal" /></label><label>Price currency<select value={newCurrency} onChange={event => setNewCurrency(event.target.value)}><option>THB</option><option>USD</option></select></label><label>Asset class<select value={newAssetClass} onChange={event => setNewAssetClass(event.target.value)}><option value="us_stock">US stock</option><option value="gold">Gold</option><option value="th_bond">Thai bond</option><option value="th_fund">Thai fund</option><option value="deposit">Deposit</option></select></label><button type="button" disabled={!newSymbol.trim() || !newName.trim()} onClick={async () => { const accountId = newHoldingSide === 'from' ? fromAccount : toAccount; const holding = await bridge.request('holdings.create', { holding: { accountId, symbol: newSymbol, name: newName, unit: newUnit, priceCurrency: newCurrency, assetClass: newAssetClass, archived: false } }); setHoldings(current => [...current, holding]); newHoldingSide === 'from' ? setFromHolding(holding.holdingId) : setToHolding(holding.holdingId); if (Number(newPrice) > 0) { const quote = { date, holdingId: holding.holdingId, price: Number(newPrice), priceCurrency: newCurrency, source: 'manual' as const }; await bridge.request('prices.append', { prices: [quote] }); setPrices(current => [...current, quote]) } setNewSymbol(''); setNewName(''); setNewPrice(''); setNewHoldingOpen(false) }}>Create holding</button></section>}
      <label>Note<input aria-label="Note" value={note} onChange={event => setNote(event.target.value)} /></label><button className="primary-action" onClick={() => void submitHolding()}>Save</button></>}</section></div>}
    {manager && <div className="account-modal"><button className="modal-scrim" aria-label="Close" onClick={() => setManager(false)} /><section className="account-form"><header><h2>Accounts & holdings</h2><button onClick={() => setManager(false)} aria-label="Close">×</button></header>{accounts.map(account => <div className="manager-row" key={account.accountId}><input disabled={props.readOnly} aria-label={`${account.name} name`} value={account.name} onChange={e => setAccounts(list => list.map(a => a.accountId === account.accountId ? { ...a, name: e.target.value } : a))} onBlur={() => !props.readOnly && void bridge.request('accounts.update', { accountId: account.accountId, account: { name: accounts.find(a => a.accountId === account.accountId)?.name } })} /><div className="manager-row-actions"><label><input disabled={props.readOnly} type="checkbox" checked={account.inDefaultBoundary} onChange={async e => { const next = { ...account, inDefaultBoundary: e.target.checked }; setAccounts(list => list.map(a => a.accountId === account.accountId ? next : a)); await bridge.request('accounts.update', { accountId: account.accountId, account: { inDefaultBoundary: next.inDefaultBoundary } }) }} />Default boundary</label><button aria-label={`Move ${account.name} up`} disabled={props.readOnly || account.order <= 1} onClick={() => void moveAccount(account.accountId, -1)}>↑</button><button aria-label={`Move ${account.name} down`} disabled={props.readOnly || account.order >= accounts.length} onClick={() => void moveAccount(account.accountId, 1)}>↓</button><button disabled={props.readOnly} onClick={async () => { await bridge.request('accounts.update', { accountId: account.accountId, account: { archived: !account.archived } }); await reload() }}>{account.archived ? 'Restore' : 'Archive'}</button></div></div>)}<button className="primary-action" disabled={props.readOnly} onClick={async () => { const name = window.prompt('Account name'); if (!name) return; const currency = window.prompt('Base currency (THB or USD)', 'THB') === 'USD' ? 'USD' : 'THB'; const account = await bridge.request('accounts.create', { account: { name, baseCurrency: currency, inDefaultBoundary: false, order: accounts.length + 1, archived: false } }); const holding = await bridge.request('holdings.create', { holding: { accountId: account.accountId, symbol: currency, name: `${currency} cash`, unit: '', priceCurrency: currency, assetClass: 'cash', archived: false } }); setAccounts(current => [...current, account]); setHoldings(current => [...current, holding]) }}>+ Add account</button><h3>Holdings</h3>{[...holdings].sort((a, b) => (accounts.find(item => item.accountId === a.accountId)?.order ?? 999) - (accounts.find(item => item.accountId === b.accountId)?.order ?? 999) || a.symbol.localeCompare(b.symbol)).map(holding => <div className="manager-row" key={holding.holdingId}><span>{accounts.find(account => account.accountId === holding.accountId)?.name ?? holding.accountId} · {holding.symbol || holding.name} {holding.unit}</span><button disabled={props.readOnly} onClick={async () => { await bridge.request('holdings.update', { holdingId: holding.holdingId, holding: { archived: !holding.archived } }); await reload() }}>{holding.archived ? 'Restore' : 'Archive'}</button></div>)}<button className="primary-action" disabled={props.readOnly} onClick={() => { setManager(false); startHoldingEntry() }}>+ Add holding</button></section></div>}
  </main>
}

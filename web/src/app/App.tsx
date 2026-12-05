import { useCallback, useEffect, useRef, useState } from 'react'
import bridge from '../bridge/client'
import { BridgeRequestError } from '../bridge/createNativeBridge'
import createLatestRequestScheduler from '../bridge/createLatestRequestScheduler'
import type { AiStatus, AppStatus, MeowJotImportResult, ReceiptImageSelection } from '../bridge/types'
import type { Account, Holding } from '../bridge/types'
import CategoryManager from '../categories/CategoryManager'
import mapCategory, { type Category } from '../categories/model'
import AccountsHomePage from '../accounts/AccountsHomePage'
import MeowJotImportPage from '../imports/MeowJotImportPage'
import ReceiptImportModal from '../receipts/ReceiptImportModal'
import ReceiptSourceDialog from '../receipts/ReceiptSourceDialog'
import SearchPage from '../search/SearchPage'
import GoogleSheetPage from '../settings/GoogleSheetPage'
import SettingsPage from '../settings/SettingsPage'
import SetupPage from '../setup/SetupPage'
import SchemaResetPage from '../setup/SchemaResetPage'
import SpreadsheetRecoveryPage from '../setup/SpreadsheetRecoveryPage'
import SummaryPage from '../summary/SummaryPage'
import TagManager from '../tags/TagManager'
import mapTag, { type Tag } from '../tags/model'
import type { Transaction, TransactionInput } from '../transactions/model'
import mapTransaction from '../transactions/model'
import TransactionForm from '../transactions/TransactionForm'
import { localDateValue, transactionLocalMonth, utcMonthForTransaction, utcMonthsForLocalMonth } from '../transactions/time'
import LoadingScreen from '../ui/LoadingScreen'
import { rollbackTo, runMigrations } from '../schema/runMigrations'
import ErrorToast from '../ui/ErrorToast'
import errorDetails, { type ErrorDetails } from '../ui/errorDetails'
import { currentVisualState } from '../visual-qa/screens'

type Screen = 'home' | 'profile' | 'sheet' | 'meowjot-import' | 'summary' | 'search' | 'categories' | 'tags'

export default function App() {
  const visualState = currentVisualState()
  const initialScreen: Screen = visualState?.startsWith('categories') ? 'categories'
    : visualState?.startsWith('summary') ? 'summary'
      : visualState === 'search' ? 'search'
        : visualState === 'tags' || visualState === 'add-tag' ? 'tags'
          : visualState === 'profile' ? 'profile'
            : visualState === 'meowjot-import' ? 'meowjot-import' : 'home'
  const [status, setStatus] = useState<AppStatus>()
  const [aiStatus, setAiStatus] = useState<AiStatus>()
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [accounts, setAccounts] = useState<Awaited<ReturnType<typeof bridge.request<'accounts.list'>>> | []>([])
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [month, setMonth] = useState(localDateValue().slice(0, 7))
  const monthRef = useRef(month)
  const [screen, setScreen] = useState<Screen>(initialScreen)
  const [openAccountsManager, setOpenAccountsManager] = useState(false)
  const [editing, setEditing] = useState<Transaction | null | undefined>(visualState?.startsWith('add-') && visualState !== 'add-tag' ? null : undefined)
  const [busy, setBusy] = useState(false)
  const [monthLoading, setMonthLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [upgrading, setUpgrading] = useState(false)
  const [error, setErrorDetails] = useState<ErrorDetails>()
  const setError = useCallback((caught?: unknown, fallback?: string) => {
    setErrorDetails(caught === undefined && fallback === undefined ? undefined : errorDetails(caught, fallback))
  }, [])
  const [notice, setNotice] = useState<string>()
  const [meowJotImportResult, setMeowJotImportResult] = useState<MeowJotImportResult>()
  const [tagManagerAdding, setTagManagerAdding] = useState(false)
  const pendingTransactionIds = useRef(new Set<string>())
  const [receiptSourceOpen, setReceiptSourceOpen] = useState(visualState === 'receipt-source')
  const [receiptSelection, setReceiptSelection] = useState<Required<Pick<ReceiptImageSelection, 'batchId' | 'images'>> | undefined>(
    visualState === 'receipt-results'
      ? { batchId: 'visual-receipts', images: [
        { id: 'receipt-1', name: 'กาแฟ.jpg' },
        { id: 'receipt-2', name: 'อาหารกลางวัน.jpg' },
        { id: 'receipt-3', name: 'รูปที่อ่านไม่ได้.jpg' },
      ] }
      : undefined,
  )
  const monthLoadScheduler = useRef(createLatestRequestScheduler({ delayMs: 220 }))

  const fetchTransactions = useCallback(async (utcMonths: string[]) => {
    const result = await bridge.request('transactions.list', { utcMonths })
    if (result.skippedRows) setNotice(`${result.skippedRows} malformed Sheet row${result.skippedRows === 1 ? ' was' : 's were'} skipped.`)
    return result.transactions.map(mapTransaction)
  }, [])

  const loadMonth = useCallback(async (value: string) => {
    setTransactions(await fetchTransactions(utcMonthsForLocalMonth(value)))
  }, [fetchTransactions])

  const load = useCallback(async ({ skipMigrations = false }: { skipMigrations?: boolean } = {}) => {
    setLoading(true)
    setError(undefined)
    try {
      const interrupted = await bridge.request('receipts.takeInterrupted', {})
      if (interrupted.completed > 0) setNotice(`เพิ่มรายการจากใบเสร็จก่อนแอปปิดสำเร็จ ${interrupted.completed} รายการ`)
      setAiStatus(await bridge.request('ai.getStatus', {}))
      let nextStatus = await bridge.request('app.getStatus', {})
      if (nextStatus.signedIn) {
        nextStatus = await bridge.request('sheet.bootstrap', {})
        setStatus(nextStatus)
        if (nextStatus.sheetReady && !nextStatus.readOnly && !skipMigrations) {
          setUpgrading(true)
          try {
            const result = await runMigrations()
            if (result.upgraded) {
              const info = await bridge.request('schema.getInfo', {})
              nextStatus = { ...nextStatus, sheetSchemaVersion: info.version ?? undefined, readOnly: info.version != null && info.version > info.latest }
              if (result.reports.length) setNotice(`Migration review: ${result.reports.join(' · ')}`)
            }
          } finally { setUpgrading(false) }
        }
      }
      setStatus(nextStatus)
      if (nextStatus.signedIn && nextStatus.sheetReady && !nextStatus.schemaResetRequired) {
        const [rows, categoryRows, tagRows, accountRows, holdingRows] = await Promise.all([
          fetchTransactions(utcMonthsForLocalMonth(month)), bridge.request('categories.list', {}), bridge.request('tags.list', {}), bridge.request('accounts.list', {}), bridge.request('holdings.list', {}),
        ])
        setTransactions(rows); setCategories(categoryRows.map(mapCategory)); setTags(tagRows.map(mapTag))
        setAccounts(accountRows)
        setHoldings(holdingRows)
        if (visualState?.startsWith('edit-transaction') && rows[0]) setEditing(rows[0])
      }
    } catch (caught) {
      setError(caught, 'Could not open your data.')
    } finally { setLoading(false) }
  }, [fetchTransactions, month, visualState])

  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => monthLoadScheduler.current.cancel(), [])

  const connect = async () => {
    setBusy(true); setError(undefined)
    try {
      await bridge.request('google.signIn', {})
      await load()
    } catch (caught) { setError(caught, 'Google connection failed.') }
    finally { setBusy(false) }
  }

  const recoverSpreadsheet = async (operation: 'sheet.restore' | 'sheet.createReplacement') => {
    setBusy(true); setError(undefined)
    try {
      setStatus(await bridge.request(operation, {}))
      await load()
    } catch (caught) { setError(caught, 'Could not recover your spreadsheet.') }
    finally { setBusy(false) }
  }

  const resetTransactions = async () => {
    setBusy(true); setError(undefined)
    try { await bridge.request('sheet.resetTransactions', {}); await load() }
    catch (caught) { setError(caught, 'อัปเดต Google Sheet ไม่ได้') }
    finally { setBusy(false) }
  }

  const manageAi = async () => {
    try { setAiStatus(await bridge.request('ai.openSettings', {})) }
    catch (caught) { setError(caught, 'เปิดการตั้งค่าผู้ให้บริการ AI ไม่ได้') }
  }

  const selectReceiptSource = async (source: 'camera' | 'gallery') => {
    setReceiptSourceOpen(false); setError(undefined)
    try {
      let current = aiStatus ?? await bridge.request('ai.getStatus', {})
      if (!current.verified) {
        setNotice('ตั้งค่าและตรวจสอบ API key ของผู้ให้บริการ AI ก่อนสแกนใบเสร็จ')
        current = await bridge.request('ai.openSettings', {})
        setAiStatus(current)
        if (!current.verified) return
      }
      if (!current.privacyNoticeSeen) {
        const accepted = window.confirm(`รูปใบเสร็จจะถูกส่งไปยัง ${current.providerName} เพื่ออ่านข้อมูล รูปจะไม่ถูกเก็บหลังประมวลผล ต้องการดำเนินการต่อหรือไม่?`)
        if (!accepted) return
        await bridge.request('receipts.acceptPrivacy', {})
        current = { ...current, privacyNoticeSeen: true }
        setAiStatus(current)
      }
      const selection = await bridge.request('receipts.pick', { source })
      if (!selection.cancelled && selection.batchId) {
        setReceiptSelection({ batchId: selection.batchId, images: selection.images })
      }
    } catch (caught) {
      setError(caught, 'เลือกรูปใบเสร็จไม่ได้')
    }
  }

  const changeMonth = (value: string) => {
    if (value > localDateValue().slice(0, 7)) return
    monthRef.current = value
    setMonth(value); setMonthLoading(true); setError(undefined)
    monthLoadScheduler.current.schedule({
      request: () => fetchTransactions(utcMonthsForLocalMonth(value)),
      onSuccess: setTransactions,
      onError: (caught) => setError(caught, 'Could not load this month.'),
      onSettled: () => setMonthLoading(false),
    })
  }

  const save = (input: TransactionInput) => {
    if (input.taxWithheldAmount && input.taxWithheldAmount > 0 && input.accountId && input.holdingId) {
      setEditing(undefined)
      const groupId = `g-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const base = { groupId, date: input.date, time: input.time, accountId: input.accountId, holdingId: input.holdingId, unitPrice: input.unitPrice ?? 1, priceCurrency: input.priceCurrency ?? 'THB', source: input.source, note: input.note, tag: input.tag, destination: input.destination, transactionNumber: input.transactionNumber, dateInferred: input.dateInferred }
      void bridge.request('transactions.createGroup', { legs: [
        { ...base, direction: 'ADD', qty: input.amount, amount: input.amount, type: 'income', category: input.category },
        { ...base, direction: 'REMOVE', qty: input.taxWithheldAmount, amount: input.taxWithheldAmount, type: 'expense', category: 'Tax' },
      ] }).then(() => loadMonth(monthRef.current)).catch(caught => setError(caught, 'Could not save the transaction.'))
      return
    }
    const original = editing ?? undefined
    const timestamp = new Date().toISOString()
    const optimistic: Transaction = {
      ...input,
      id: original?.id ?? `optimistic-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      createdAt: original?.createdAt ?? timestamp,
      updatedAt: timestamp,
    }
    pendingTransactionIds.current.add(optimistic.id)
    setError(undefined)
    setEditing(undefined)
    if (screen === 'search') setScreen('home')
    setTransactions((current) => {
      const withoutChanged = current.filter((item) => item.id !== optimistic.id)
      return transactionLocalMonth(optimistic) === monthRef.current ? [optimistic, ...withoutChanged] : withoutChanged
    })

    void (async () => {
      try {
        const result = original
          ? await bridge.request('transactions.update', { id: original.id, sourceUtcMonth: utcMonthForTransaction(original), transaction: input })
          : await bridge.request('transactions.create', { transaction: input })
        const persisted = mapTransaction(result)
        setTransactions((current) => {
          const withoutOptimistic = current.filter((item) => item.id !== optimistic.id && item.id !== persisted.id)
          return transactionLocalMonth(persisted) === monthRef.current ? [persisted, ...withoutOptimistic] : withoutOptimistic
        })
      } catch (caught) {
        setTransactions((current) => {
          const rolledBack = current.filter((item) => item.id !== optimistic.id)
          return original && transactionLocalMonth(original) === monthRef.current ? [original, ...rolledBack] : rolledBack
        })
        const details = errorDetails(caught, 'Could not save the transaction.')
        if (caught instanceof BridgeRequestError && caught.code === 'DUPLICATE_RECEIPT') {
          details.message = 'รายการนี้ซ้ำกับรายการที่มีอยู่'
        }
        setErrorDetails(details)
      } finally {
        pendingTransactionIds.current.delete(optimistic.id)
      }
    })()
  }

  const remove = (transaction: Transaction) => {
    pendingTransactionIds.current.add(transaction.id)
    setError(undefined)
    setEditing(undefined)
    if (screen === 'search') setScreen('home')
    setTransactions((current) => current.filter((item) => item.id !== transaction.id))

    void bridge.request('transactions.delete', { id: transaction.id, utcMonth: utcMonthForTransaction(transaction) })
      .then(() => setTransactions((current) => current.filter((item) => item.id !== transaction.id)))
      .catch((caught) => {
        setTransactions((current) => transactionLocalMonth(transaction) === monthRef.current && !current.some((item) => item.id === transaction.id)
          ? [transaction, ...current]
          : current)
        setError(caught, 'Could not delete the transaction.')
      })
      .finally(() => pendingTransactionIds.current.delete(transaction.id))
  }

  const editTransaction = (transaction: Transaction) => {
    if (!pendingTransactionIds.current.has(transaction.id)) setEditing(transaction)
  }

  const refresh = async () => {
    if (refreshing) return
    setRefreshing(true)
    try {
      const [categoryRows, tagRows] = await Promise.all([bridge.request('categories.list', {}), bridge.request('tags.list', {}), loadMonth(month)])
      setCategories(categoryRows.map(mapCategory)); setTags(tagRows.map(mapTag))
    } catch (caught) { setError(caught, 'Could not refresh your Sheet.') }
    finally { setRefreshing(false) }
  }

  const refreshSheetAccount = async () => {
    if (refreshing) return
    setRefreshing(true); setError(undefined)
    try { setStatus(await bridge.request('sheet.bootstrap', {})) }
    catch (caught) { setError(caught, 'Could not refresh your Google Sheet account.') }
    finally { setRefreshing(false) }
  }

  const disconnect = async () => {
    setBusy(true)
    try { setStatus(await bridge.request('google.disconnect', {})); setTransactions([]); setScreen('home') }
    catch (caught) { setError(caught, 'Could not disconnect Google.') }
    finally { setBusy(false) }
  }

  const importMeowJot = async () => {
    setBusy(true); setError(undefined)
    try {
      const result = await bridge.request('imports.meowjot', {})
      setMeowJotImportResult(result)
      if (!result.cancelled) await loadMonth(month)
    } catch (caught) {
      setError(caught, 'Could not import the MeowJot CSV.')
    } finally { setBusy(false) }
  }

  const rollbackSchema = async () => {
    setBusy(true); setError(undefined)
    try { await rollbackTo(3, true); await load({ skipMigrations: true }) }
    catch (caught) { setError(caught, 'Could not roll back the sheet.') }
    finally { setBusy(false) }
  }

  const loadSampleData = async () => {
    setBusy(true); setError(undefined)
    try {
      const currentAccounts = await bridge.request('accounts.list', {})
      const desiredAccounts = [
        ['kbank', 'KBank', 'THB', true], ['truemoney', 'TrueMoney', 'THB', true], ['cash', 'Cash', 'THB', true], ['dime', 'Dime', 'USD', false], ['gold', 'Gold', 'THB', false],
      ] as const
      const accountIds = new Set(currentAccounts.map(account => account.accountId))
      for (const [accountId, name, baseCurrency, inDefaultBoundary] of desiredAccounts) if (!accountIds.has(accountId)) {
        await bridge.request('accounts.create', { account: { accountId, name, baseCurrency, inDefaultBoundary, order: desiredAccounts.findIndex(row => row[0] === accountId) + 1, archived: false } })
      }
      const currentHoldings = await bridge.request('holdings.list', {})
      const desiredHoldings = [
        ['kbank-cash-thb', 'kbank', 'THB', 'Cash', '', 'THB', 'cash'], ['truemoney-cash-thb', 'truemoney', 'THB', 'Cash', '', 'THB', 'cash'], ['cash-cash-thb', 'cash', 'THB', 'Cash', '', 'THB', 'cash'], ['dime-cash-usd', 'dime', 'USD', 'USD cash', '', 'USD', 'cash'], ['dime-nvda', 'dime', 'NVDA', 'NVIDIA', 'share', 'USD', 'us_stock'], ['dime-voo', 'dime', 'VOO', 'Vanguard S&P 500', 'share', 'USD', 'us_stock'], ['gold-bar', 'gold', 'GOLD', 'Gold bar', 'baht-weight', 'THB', 'gold'],
      ] as const
      const holdingIds = new Set(currentHoldings.map(holding => holding.holdingId))
      for (const [holdingId, accountId, symbol, name, unit, priceCurrency, assetClass] of desiredHoldings) if (!holdingIds.has(holdingId)) await bridge.request('holdings.create', { holding: { holdingId, accountId, symbol, name, unit, priceCurrency, assetClass, archived: false } })
      await bridge.request('prices.append', { prices: [
        { date: '2026-11-01', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB', source: 'manual' }, { date: '2026-12-01', holdingId: 'fx-usdthb', price: 34.2, priceCurrency: 'THB', source: 'manual' },
        { date: '2026-12-01', holdingId: 'dime-nvda', price: 236, priceCurrency: 'USD', source: 'manual' }, { date: '2026-12-01', holdingId: 'dime-voo', price: 512, priceCurrency: 'USD', source: 'manual' }, { date: '2026-12-01', holdingId: 'gold-bar', price: 64000, priceCurrency: 'THB', source: 'manual' },
      ] })
      const makeLeg = (groupId: string, date: string, direction: 'ADD' | 'REMOVE', accountId: string, holdingId: string, qty: number, unitPrice: number, priceCurrency: string, category: string | null, note: string) => ({ groupId, date, time: '12:00:00', type: direction === 'ADD' ? 'income' : 'expense', category, tag: null, amount: qty * unitPrice, note, destination: null, transactionNumber: null, source: 'manual', dateInferred: false, direction, accountId, holdingId, qty, unitPrice, priceCurrency, evidenceUrl: null })
      const legs = [
        makeLeg('sample-salary', '2026-11-01', 'ADD', 'kbank', 'kbank-cash-thb', 45000, 1, 'THB', 'Salary', 'November salary'),
        makeLeg('sample-lunch', '2026-11-02', 'REMOVE', 'kbank', 'kbank-cash-thb', 120, 1, 'THB', 'Food', 'Lunch'), makeLeg('sample-grab', '2026-11-03', 'REMOVE', 'kbank', 'kbank-cash-thb', 185, 1, 'THB', 'Transport', 'Grab'),
        makeLeg('sample-transfer', '2026-11-04', 'REMOVE', 'kbank', 'kbank-cash-thb', 500, 1, 'THB', null, 'Wallet transfer'), makeLeg('sample-transfer', '2026-11-04', 'ADD', 'truemoney', 'truemoney-cash-thb', 500, 1, 'THB', null, 'Wallet transfer'),
        makeLeg('sample-atm', '2026-11-05', 'REMOVE', 'kbank', 'kbank-cash-thb', 1000, 1, 'THB', null, 'ATM withdrawal'), makeLeg('sample-atm', '2026-11-05', 'ADD', 'cash', 'cash-cash-thb', 1000, 1, 'THB', null, 'ATM withdrawal'),
        makeLeg('sample-cash-food', '2026-11-05', 'REMOVE', 'cash', 'cash-cash-thb', 90, 1, 'THB', 'Food', 'Street food'), makeLeg('sample-wallet-food', '2026-11-06', 'REMOVE', 'truemoney', 'truemoney-cash-thb', 165, 1, 'THB', 'Food', 'Lunch'),
        makeLeg('sample-topup', '2026-11-07', 'REMOVE', 'kbank', 'kbank-cash-thb', 3500, 1, 'THB', null, 'Dime top-up'), makeLeg('sample-topup', '2026-11-07', 'ADD', 'dime', 'dime-cash-usd', 100, 35, 'THB', null, 'Dime top-up'),
        makeLeg('sample-opening', '2026-11-01', 'ADD', 'truemoney', 'truemoney-cash-thb', 1200, 1, 'THB', null, 'Opening balance'),
        makeLeg('sample-nvda', '2026-11-10', 'REMOVE', 'dime', 'dime-cash-usd', 100, 1, 'USD', null, 'Buy NVDA'), makeLeg('sample-nvda', '2026-11-10', 'ADD', 'dime', 'dime-nvda', 0.5, 200, 'USD', null, 'Buy NVDA'), makeLeg('sample-nvda-fee', '2026-11-10', 'REMOVE', 'dime', 'dime-cash-usd', 0.15, 1, 'USD', 'Fees', 'NVDA fee'),
        makeLeg('sample-voo', '2026-11-12', 'REMOVE', 'dime', 'dime-cash-usd', 48, 1, 'USD', null, 'Buy VOO'), makeLeg('sample-voo', '2026-11-12', 'ADD', 'dime', 'dime-voo', 0.1, 480, 'USD', null, 'Buy VOO'),
        makeLeg('sample-dividend', '2026-12-01', 'ADD', 'dime', 'dime-cash-usd', 2, 1, 'USD', 'Dividend', 'VOO dividend'), makeLeg('sample-dividend', '2026-12-01', 'REMOVE', 'dime', 'dime-cash-usd', 0.3, 1, 'USD', 'Tax', 'Dividend tax'),
        makeLeg('sample-gold', '2026-11-15', 'REMOVE', 'kbank', 'kbank-cash-thb', 2505, 1, 'THB', null, 'Gold purchase'), makeLeg('sample-gold', '2026-11-15', 'ADD', 'gold', 'gold-bar', 0.04, 62625, 'THB', null, 'Gold purchase'),
      ]
      await bridge.request('transactions.createGroup', { legs })
      await load()
      setNotice('Sample data loaded.')
    } catch (caught) { setError(caught, 'Could not load sample data.') }
    finally { setBusy(false) }
  }

  if (upgrading) return <div className="schema-upgrading" role="status">Upgrading your sheet…</div>
  if (loading) return <LoadingScreen />
  if (status?.signedIn && status.spreadsheetTrashed) return <SpreadsheetRecoveryPage busy={busy} error={error?.message} onCreateNew={() => void recoverSpreadsheet('sheet.createReplacement')} onRestore={() => void recoverSpreadsheet('sheet.restore')} spreadsheetUrl={status.spreadsheetUrl} />
  if (status?.signedIn && status.schemaResetRequired) return <SchemaResetPage busy={busy} error={error?.message} onConfirm={() => void resetTransactions()} />
  if (!status?.signedIn || !status.sheetReady) return <>
    <SetupPage busy={busy} onConnect={() => void connect()} />
    {error && <ErrorToast error={error} onDismiss={() => setError(undefined)} />}
  </>

  const common = { busy, setError, setNotice }
  const visibleTransactions = transactions
  const entryType = visualState === 'add-income' ? 'income' : visualState === 'add-transfer' ? 'transfer' : 'expense'
  return (
    <div className={`phone-canvas screen-${screen}`} data-visual-ready="true">
      {status.spreadsheetName && status.spreadsheetName !== 'NgernPaiNai_data' && <div className="test-sheet-badge" role="status">TEST DATA: {status.spreadsheetName}</div>}
      {status.readOnly && <div className="schema-readonly-banner" role="alert">This sheet was created with schema v{status.sheetSchemaVersion}. Update the app to make changes.</div>}
      {!status.readOnly && status.sheetSchemaVersion != null && status.sheetSchemaVersion < 4 && <div className="schema-readonly-banner" role="alert">Sheet upgrade is incomplete. Reopen the app to retry before making changes.</div>}
      {error && <ErrorToast error={error} onDismiss={() => setError(undefined)} />}
      {notice && <button className="toast notice" onClick={() => setNotice(undefined)} type="button">{notice}<span>Dismiss</span></button>}
      {screen === 'home' && <AccountsHomePage onError={setError} busy={busy} month={month} transactions={visibleTransactions} readOnly={status.readOnly} openManager={openAccountsManager && !status.readOnly} monthPickerOpenInitially={visualState === 'home-month-picker'} onAdd={() => { if (!status.readOnly) setEditing(null) }} onEdit={editTransaction} onMonthChange={changeMonth} onOpenProfile={() => setScreen('profile')} onOpenSearch={() => setScreen('search')} onOpenSummary={() => setScreen('summary')} onRefresh={() => void refresh()} onScanReceipt={() => { if (!status.readOnly) setReceiptSourceOpen(true) }} />}
      {screen === 'profile' && <SettingsPage onLoadSampleData={() => void loadSampleData()} onSummary={() => setScreen('summary')} onAdd={() => { if (!status.readOnly) setEditing(null) }} onScanReceipt={() => { if (!status.readOnly) setReceiptSourceOpen(true) }} aiStatus={aiStatus} busy={busy} onDisconnect={() => void disconnect()} onHome={() => setScreen('home')} onImportMeowJot={() => { if (status.readOnly) return; setMeowJotImportResult(undefined); setScreen('meowjot-import') }} onManageAi={() => void manageAi()} onManageSheet={() => setScreen('sheet')} onManageAccounts={() => { setOpenAccountsManager(!status.readOnly); setScreen('home') }} onManageCategories={() => { if (!status.readOnly) setScreen('categories') }} onManageTags={() => { if (!status.readOnly) { setTagManagerAdding(false); setScreen('tags') } }} onRollback={() => { if (!status.readOnly) void rollbackSchema() }} status={status} />}
      {screen === 'sheet' && <GoogleSheetPage onBack={() => setScreen('profile')} onRefresh={() => void refreshSheetAccount()} refreshing={refreshing} status={status} />}
      {screen === 'meowjot-import' && <MeowJotImportPage busy={busy} onBack={() => setScreen('profile')} onImport={() => void importMeowJot()} result={meowJotImportResult} />}
      {screen === 'summary' && <SummaryPage accounts={accounts} onOpenProfile={() => setScreen('profile')} onAdd={() => { if (!status.readOnly) setEditing(null) }} onScanReceipt={() => { if (!status.readOnly) setReceiptSourceOpen(true) }} categories={categories} readOnly={status.readOnly} initialView={visualState === 'summary-categories' ? 'list' : 'chart'} latestMonth={localDateValue().slice(0, 7)} loading={monthLoading} month={month} monthPickerOpenInitially={visualState === 'summary-month-picker'} onBack={() => setScreen('home')} onChangeMonth={changeMonth} onEdit={editTransaction} transactions={visibleTransactions} />}
      {screen === 'search' && <SearchPage categories={categories} fetchTransactions={fetchTransactions} onBack={() => setScreen('home')} onEdit={editTransaction} visualKeyboard={visualState === 'search'} />}
      {screen === 'categories' && <CategoryManager {...common} categories={categories} initialType={visualState === 'categories-income' ? 'income' : 'expense'} onBack={() => setScreen('profile')} onChange={setCategories} />}
      {screen === 'tags' && <TagManager {...common} initialAdding={tagManagerAdding || visualState === 'add-tag'} onBack={() => { setTagManagerAdding(false); setScreen('profile') }} onChange={setTags} tags={tags} visualKeyboard={visualState === 'add-tag'} />}
      {receiptSourceOpen && <ReceiptSourceDialog onCancel={() => setReceiptSourceOpen(false)} onSelect={(source) => void selectReceiptSource(source)} />}
      {receiptSelection && <ReceiptImportModal onClose={() => { setReceiptSelection(undefined); void loadMonth(month) }} onEdit={editTransaction} onTransactionAdded={(transaction) => { if (transactionLocalMonth(transaction) === month) setTransactions((current) => [transaction, ...current.filter((item) => item.id !== transaction.id)]) }} onTransactionDeleted={(id) => setTransactions((current) => current.filter((item) => item.id !== id))} selection={receiptSelection} />}
      {editing !== undefined && !status.readOnly && <TransactionForm accounts={accounts as Account[]} holdings={holdings} categories={categories} initialCategoryPickerOpen={visualState?.startsWith('add-expense-picker')} initialType={entryType} onCancel={() => setEditing(undefined)} onDelete={editing ? () => remove(editing) : undefined} onManageCategories={() => { setEditing(undefined); setScreen('categories') }} onManageTags={() => { setEditing(undefined); setTagManagerAdding(true); setScreen('tags') }} onSubmit={save} tags={tags} transaction={editing ?? undefined} />}
    </div>
  )
}

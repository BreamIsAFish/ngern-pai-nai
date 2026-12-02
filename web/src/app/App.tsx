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

  if (upgrading) return <div className="schema-upgrading" role="status">Upgrading your sheet…</div>
  if (loading) return <LoadingScreen />
  if (status?.signedIn && status.spreadsheetTrashed) return <SpreadsheetRecoveryPage busy={busy} error={error?.message} onCreateNew={() => void recoverSpreadsheet('sheet.createReplacement')} onRestore={() => void recoverSpreadsheet('sheet.restore')} spreadsheetUrl={status.spreadsheetUrl} />
  if (status?.signedIn && status.schemaResetRequired) return <SchemaResetPage busy={busy} error={error?.message} onConfirm={() => void resetTransactions()} />
  if (!status?.signedIn || !status.sheetReady) return <SetupPage busy={busy} error={error?.message} onConnect={() => void connect()} />

  const common = { busy, setError, setNotice }
  const visibleTransactions = transactions
  const summaryAccountId = localStorage.getItem('selected-account') ?? 'all'
  const summaryBoundary = new Set(accounts.filter(account => !account.archived && (summaryAccountId === 'all' ? account.inDefaultBoundary : account.accountId === summaryAccountId)).map(account => account.accountId))
  const summaryTransactions = visibleTransactions.filter(transaction => (!transaction.accountId || summaryBoundary.has(transaction.accountId)) && transaction.category !== 'Transfer')
  const entryType = visualState === 'add-income' ? 'income' : visualState === 'add-transfer' ? 'transfer' : 'expense'
  return (
    <div className={`phone-canvas screen-${screen}`} data-visual-ready="true">
      {status.spreadsheetName && status.spreadsheetName !== 'NgernPaiNai_data' && <div className="test-sheet-badge" role="status">TEST DATA: {status.spreadsheetName}</div>}
      {status.readOnly && <div className="schema-readonly-banner" role="alert">This sheet was created with schema v{status.sheetSchemaVersion}. Update the app to make changes.</div>}
      {!status.readOnly && status.sheetSchemaVersion != null && status.sheetSchemaVersion < 4 && <div className="schema-readonly-banner" role="alert">Sheet upgrade is incomplete. Reopen the app to retry before making changes.</div>}
      {error && <ErrorToast error={error} onDismiss={() => setError(undefined)} />}
      {notice && <button className="toast notice" onClick={() => setNotice(undefined)} type="button">{notice}<span>Dismiss</span></button>}
      {screen === 'home' && <AccountsHomePage busy={busy} month={month} transactions={visibleTransactions} readOnly={status.readOnly} openManager={openAccountsManager && !status.readOnly} monthPickerOpenInitially={visualState === 'home-month-picker'} onAdd={() => { if (!status.readOnly) setEditing(null) }} onEdit={editTransaction} onMonthChange={changeMonth} onOpenProfile={() => setScreen('profile')} onOpenSearch={() => setScreen('search')} onOpenSummary={() => setScreen('summary')} onRefresh={() => void refresh()} onScanReceipt={() => { if (!status.readOnly) setReceiptSourceOpen(true) }} />}
      {screen === 'profile' && <SettingsPage onSummary={() => setScreen('summary')} onAdd={() => { if (!status.readOnly) setEditing(null) }} onScanReceipt={() => { if (!status.readOnly) setReceiptSourceOpen(true) }} aiStatus={aiStatus} busy={busy} onDisconnect={() => void disconnect()} onHome={() => setScreen('home')} onImportMeowJot={() => { if (status.readOnly) return; setMeowJotImportResult(undefined); setScreen('meowjot-import') }} onManageAi={() => void manageAi()} onManageSheet={() => setScreen('sheet')} onManageAccounts={() => { setOpenAccountsManager(!status.readOnly); setScreen('home') }} onManageCategories={() => { if (!status.readOnly) setScreen('categories') }} onManageTags={() => { if (!status.readOnly) { setTagManagerAdding(false); setScreen('tags') } }} onRollback={() => { if (!status.readOnly) void rollbackSchema() }} status={status} />}
      {screen === 'sheet' && <GoogleSheetPage onBack={() => setScreen('profile')} onRefresh={() => void refreshSheetAccount()} refreshing={refreshing} status={status} />}
      {screen === 'meowjot-import' && <MeowJotImportPage busy={busy} onBack={() => setScreen('profile')} onImport={() => void importMeowJot()} result={meowJotImportResult} />}
      {screen === 'summary' && <SummaryPage onOpenProfile={() => setScreen('profile')} onAdd={() => { if (!status.readOnly) setEditing(null) }} onScanReceipt={() => { if (!status.readOnly) setReceiptSourceOpen(true) }} categories={categories} readOnly={status.readOnly} initialView={visualState === 'summary-categories' ? 'list' : 'chart'} latestMonth={localDateValue().slice(0, 7)} loading={monthLoading} month={month} monthPickerOpenInitially={visualState === 'summary-month-picker'} onBack={() => setScreen('home')} onChangeMonth={changeMonth} onEdit={editTransaction} transactions={summaryTransactions} />}
      {screen === 'search' && <SearchPage categories={categories} fetchTransactions={fetchTransactions} onBack={() => setScreen('home')} onEdit={editTransaction} visualKeyboard={visualState === 'search'} />}
      {screen === 'categories' && <CategoryManager {...common} categories={categories} initialType={visualState === 'categories-income' ? 'income' : 'expense'} onBack={() => setScreen('profile')} onChange={setCategories} />}
      {screen === 'tags' && <TagManager {...common} initialAdding={tagManagerAdding || visualState === 'add-tag'} onBack={() => { setTagManagerAdding(false); setScreen('profile') }} onChange={setTags} tags={tags} visualKeyboard={visualState === 'add-tag'} />}
      {receiptSourceOpen && <ReceiptSourceDialog onCancel={() => setReceiptSourceOpen(false)} onSelect={(source) => void selectReceiptSource(source)} />}
      {receiptSelection && <ReceiptImportModal onClose={() => { setReceiptSelection(undefined); void loadMonth(month) }} onEdit={editTransaction} onTransactionAdded={(transaction) => { if (transactionLocalMonth(transaction) === month) setTransactions((current) => [transaction, ...current.filter((item) => item.id !== transaction.id)]) }} onTransactionDeleted={(id) => setTransactions((current) => current.filter((item) => item.id !== id))} selection={receiptSelection} />}
      {editing !== undefined && !status.readOnly && <TransactionForm accounts={accounts as Account[]} holdings={holdings} categories={categories} initialCategoryPickerOpen={visualState?.startsWith('add-expense-picker')} initialType={entryType} onCancel={() => setEditing(undefined)} onDelete={editing ? () => remove(editing) : undefined} onManageCategories={() => { setEditing(undefined); setScreen('categories') }} onManageTags={() => { setEditing(undefined); setTagManagerAdding(true); setScreen('tags') }} onSubmit={save} tags={tags} transaction={editing ?? undefined} />}
    </div>
  )
}

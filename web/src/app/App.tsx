import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import bridge, { setSheetWriteAllowed } from '../bridge/client'
import type { AiStatus, AppStatus, MeowJotImportResult, Price, ReceiptImageSelection } from '../bridge/types'
import AccountsManager from '../accounts/AccountsManager'
import CategoryManager from '../categories/CategoryManager'
import type { Category } from '../categories/model'
import LedgerForm from '../entry/LedgerForm'
import HomePage from '../home/HomePage'
import { groupLegs, toLegs, type LedgerGroup } from '../ledger/engine'
import { sampleAccounts, sampleGroups, sampleHoldings, samplePrices } from '../ledger/sampleData'
import useLedgerData from '../ledger/useLedgerData'
import ReceiptSourceDialog from '../receipts/ReceiptSourceDialog'
import { rollbackTo, runMigrations } from '../schema/runMigrations'
import SearchPage from '../search/SearchPage'
import GoogleSheetPage from '../settings/GoogleSheetPage'
import SettingsPage from '../settings/SettingsPage'
import SchemaResetPage from '../setup/SchemaResetPage'
import SetupPage from '../setup/SetupPage'
import SpreadsheetRecoveryPage from '../setup/SpreadsheetRecoveryPage'
import TagManager from '../tags/TagManager'
import type { Tag } from '../tags/model'
import mapTransaction, { type Transaction } from '../transactions/model'
import { localDateValue } from '../transactions/time'
import ErrorToast from '../ui/ErrorToast'
import errorDetails, { type ErrorDetails, type ReportError } from '../ui/errorDetails'
import { BridgeRequestError } from '../bridge/createNativeBridge'
import LoadingScreen from '../ui/LoadingScreen'
import LazyFallback from '../ui/LazyFallback'
import { ConfirmDialog } from '../ui/Sheet'
import { currentVisualState } from '../visual-qa/screens'
import startupError from './startupError'
import { isAllowedSheetTitle } from '../schema/sheetSafety'
import useSkin from '../theme/useSkin'

const MeowJotImportPage = lazy(() => import('../imports/MeowJotImportPage'))
const ReceiptImportModal = lazy(() => import('../receipts/ReceiptImportModal'))
const SummaryPage = lazy(() => import('../summary/SummaryPage'))
const AccountPage = lazy(() => import('../accounts/AccountPage'))

type Screen = 'home' | 'profile' | 'sheet' | 'meowjot-import' | 'summary' | 'search' | 'categories' | 'tags' | 'accounts' | 'account-detail'
type Entry = { group?: LedgerGroup }

export default function App() {
  const { skin } = useSkin()
  const visualState = currentVisualState()
  const initialScreen: Screen = visualState?.startsWith('categories') ? 'categories'
    : visualState?.startsWith('summary') ? 'summary'
      : visualState === 'search' ? 'search'
        : visualState === 'tags' || visualState === 'add-tag' ? 'tags'
          : visualState === 'profile' ? 'profile'
            : visualState === 'meowjot-import' ? 'meowjot-import' : 'home'
  const [status, setStatus] = useState<AppStatus>()
  const [compatibility, setCompatibility] = useState<'checking' | 'supported' | 'unsupported'>('checking')
  const [sheetBlocked, setSheetBlocked] = useState(false)
  const configuredSheetTitle = useRef<string | undefined>(undefined)
  const [aiStatus, setAiStatus] = useState<AiStatus>()
  const ledger = useLedgerData()
  const { data } = ledger
  const [categories, setCategories] = useState<Category[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [month, setMonth] = useState(localDateValue().slice(0, 7))
  const [selected, setSelectedState] = useState(() => localStorage.getItem('selected-account') ?? 'all')
  const [screen, setScreen] = useState<Screen>(initialScreen)
  const [accountsReturnTo, setAccountsReturnTo] = useState<Screen>('profile')
  const [accountSetup, setAccountSetup] = useState<{ kind: 'account' | 'holding'; accountId?: string }>()
  const [accountEditId, setAccountEditId] = useState<string>()
  const [accountDetailId, setAccountDetailId] = useState<string>()
  const [entry, setEntry] = useState<Entry | undefined>(visualState?.startsWith('add-') && visualState !== 'add-tag' ? {} : undefined)
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const lastResumeReload = useRef(0)
  const [syncing, setSyncing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [upgrading, setUpgrading] = useState(false)
  const [error, setErrorDetails] = useState<ErrorDetails>()
  const setError = useCallback((caught?: unknown, fallback?: string) => {
    setErrorDetails(caught === undefined && fallback === undefined ? undefined : errorDetails(caught, fallback))
  }, [])
  const [notice, setNotice] = useState<string>()
  const [meowJotImportResult, setMeowJotImportResult] = useState<MeowJotImportResult>()
  const [tagManagerAdding, setTagManagerAdding] = useState(false)
  const [receiptSourceOpen, setReceiptSourceOpen] = useState(visualState === 'receipt-source')
  const [privacyAsk, setPrivacyAsk] = useState<{ source: 'camera' | 'gallery'; provider: string }>()
  const [receiptSelection, setReceiptSelection] = useState<Required<Pick<ReceiptImageSelection, 'batchId' | 'images'>> | undefined>(
    visualState === 'receipt-results'
      ? { batchId: 'visual-receipts', images: [
        { id: 'receipt-1', name: 'กาแฟ.jpg' },
        { id: 'receipt-2', name: 'อาหารกลางวัน.jpg' },
        { id: 'receipt-3', name: 'รูปที่อ่านไม่ได้.jpg' },
      ] }
      : undefined,
  )

  // Notices fade after 4 s; errors stay until dismissed.
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(undefined), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const setSelected = (id: string) => { setSelectedState(id); localStorage.setItem('selected-account', id) }

  const reloadLedger = useCallback(async (force = false) => {
    setSyncing(true)
    try {
      const { skipped } = await ledger.reload(force)
      if (skipped) setNotice(`${skipped} malformed Sheet row${skipped === 1 ? ' was' : 's were'} skipped.`)
    } catch (caught) { setError(caught, 'Could not load your transactions.') }
    finally { setSyncing(false) }
  }, [ledger.reload, setError]) // eslint-disable-line react-hooks/exhaustive-deps

  const reloadLedgerTables = useCallback(async () => {
    try { await ledger.reloadTables() }
    catch (caught) { setError(caught, 'Could not load your accounts and holdings.') }
  }, [ledger.reloadTables, setError])

  const load = useCallback(async ({ skipMigrations = false }: { skipMigrations?: boolean } = {}) => {
    setLoading(true)
    setError(undefined)
    try {
      const interrupted = await bridge.request('receipts.takeInterrupted', {})
      if (interrupted.completed > 0) setNotice(`เพิ่มรายการจากใบเสร็จก่อนแอปปิดสำเร็จ ${interrupted.completed} รายการ`)
      setAiStatus(await bridge.request('ai.getStatus', {}))
      let nextStatus = await bridge.request('app.getStatus', {})
      if (nextStatus.signedIn) {
        let allowed = isAllowedSheetTitle(configuredSheetTitle.current)
        if (nextStatus.sheetReady) {
          const info = await bridge.request('schema.getInfo', {})
          allowed = isAllowedSheetTitle(info.title)
          nextStatus = { ...nextStatus, sheetSchemaVersion: info.version ?? undefined, readOnly: info.unsupportedMessage != null || (info.version != null && info.version > info.latest), sheetSchemaMessage: info.unsupportedMessage }
          if (!allowed) {
            nextStatus = { ...nextStatus, readOnly: true, sheetSchemaVersion: info.version ?? undefined, sheetSchemaMessage: info.unsupportedMessage }
          }
        }
        setSheetWriteAllowed(allowed)
        setSheetBlocked(!allowed)
        if (allowed && !nextStatus.readOnly) {
          nextStatus = await bridge.request('sheet.bootstrap', {})
          const info = await bridge.request('schema.getInfo', {})
          nextStatus = { ...nextStatus, sheetSchemaVersion: info.version ?? undefined, readOnly: info.unsupportedMessage != null || (info.version != null && info.version > info.latest), sheetSchemaMessage: info.unsupportedMessage }
        }
        setStatus(nextStatus)
        if (nextStatus.sheetSchemaMessage) return
        if (allowed && nextStatus.sheetReady && !nextStatus.readOnly && !skipMigrations) {
          setUpgrading(true)
          try {
            const result = await runMigrations()
            if (result.upgraded) {
              const info = await bridge.request('schema.getInfo', {})
              nextStatus = { ...nextStatus, sheetSchemaVersion: info.version ?? undefined, readOnly: info.unsupportedMessage != null || (info.version != null && info.version > info.latest), sheetSchemaMessage: info.unsupportedMessage }
              if (result.reports.length) setNotice(`Migration review: ${result.reports.join(' · ')}`)
            }
          } finally { setUpgrading(false) }
        }
      }
      setStatus(nextStatus)
      if (nextStatus.signedIn && nextStatus.sheetReady && !nextStatus.schemaResetRequired) {
        const loaded = await ledger.reload()
        setCategories(loaded.categories); setTags(loaded.tags)
      if (loaded.skipped) setNotice(`${loaded.skipped} malformed Sheet row${loaded.skipped === 1 ? ' was' : 's were'} skipped.`)
      }
    } catch (caught) {
      setErrorDetails(startupError(caught))
    } finally { setLoading(false) }
  }, [ledger.reload, setError]) // eslint-disable-line react-hooks/exhaustive-deps

  const saveError: ReportError = (caught, fallback) => {
    const details = errorDetails(caught, fallback)
    if (caught instanceof BridgeRequestError && caught.code === 'DUPLICATE_RECEIPT') details.message = 'รายการนี้ซ้ำกับรายการที่มีอยู่'
    setErrorDetails(details)
  }
  useEffect(() => {
    void bridge.request('app.capabilities', {}).then(capabilities => {
      if (capabilities.ledgerVersion < 2) {
        setCompatibility('unsupported')
        return
      }
      configuredSheetTitle.current = capabilities.configuredSheetTitle
      setCompatibility('supported')
      void load()
    }).catch(() => setCompatibility('unsupported'))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible' || !data.loaded || !status?.sheetReady) return
      const now = Date.now()
      if (now - lastResumeReload.current < 60_000) return
      lastResumeReload.current = now
      void reloadLedger(true)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [data.loaded, reloadLedger, status?.sheetReady])
  useEffect(() => {
    if (visualState?.startsWith('edit-transaction') && data.groups[0] && !entry) setEntry({ group: data.groups[0] })
  }, [data.groups]) // eslint-disable-line react-hooks/exhaustive-deps

  const connect = async () => {
    setBusy(true); setError(undefined)
    try { await bridge.request('google.signIn', {}); await load() }
    catch (caught) { setError(caught, 'Google connection failed.') }
    finally { setBusy(false) }
  }

  const recoverSpreadsheet = async (operation: 'sheet.restore' | 'sheet.createReplacement') => {
    setBusy(true); setError(undefined)
    try { setStatus(await bridge.request(operation, {})); await load() }
    catch (caught) { setError(caught, 'Could not recover your spreadsheet.') }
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

  const pickReceipts = async (source: 'camera' | 'gallery') => {
    try {
      const selection = await bridge.request('receipts.pick', { source })
      if (!selection.cancelled && selection.batchId) setReceiptSelection({ batchId: selection.batchId, images: selection.images })
    } catch (caught) { setError(caught, 'เลือกรูปใบเสร็จไม่ได้') }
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
      if (!current.privacyNoticeSeen) { setPrivacyAsk({ source, provider: current.providerName }); return }
      await pickReceipts(source)
    } catch (caught) { setError(caught, 'เลือกรูปใบเสร็จไม่ได้') }
  }

  const acceptPrivacy = async () => {
    const ask = privacyAsk
    setPrivacyAsk(undefined)
    if (!ask) return
    try {
      await bridge.request('receipts.acceptPrivacy', {})
      setAiStatus(current => current ? { ...current, privacyNoticeSeen: true } : current)
      await pickReceipts(ask.source)
    } catch (caught) { setError(caught, 'เลือกรูปใบเสร็จไม่ได้') }
  }

  const changeMonth = (value: string) => { if (value <= localDateValue().slice(0, 7)) setMonth(value) }

  const openAdd = () => { if (!status?.readOnly) setEntry({}) }
  const openGroup = (group: LedgerGroup) => { if (!status?.readOnly) setEntry({ group }) }
  const openTransaction = (transaction: Transaction) => {
    const groupId = transaction.groupId || transaction.id
    const group = data.groups.find(item => item.groupId === groupId) ?? groupLegs(toLegs([transaction]))[0]
    if (group) openGroup(group)
  }

  const entrySaved = async (message: string, entryMonth?: string) => {
    setEntry(undefined)
    if (entryMonth) setMonth(entryMonth)
    if (screen === 'search') setScreen('home')
    setNotice(message)
    await reloadLedger()
  }

  const savePrices = async (prices: Price[]) => {
    try {
      await bridge.request('prices.append', { prices })
      ledger.setPrices(current => [...current, ...prices])
      setNotice(`${prices.length} ${prices.length === 1 ? 'price' : 'prices'} saved.`)
    } catch (caught) { setError(caught, 'Could not save prices.') }
  }

  const refreshSheetAccount = async () => {
    if (refreshing) return
    setRefreshing(true); setError(undefined)
    try {
      setStatus(await bridge.request('sheet.bootstrap', {}))
      await reloadLedger(true)
    }
    catch (caught) { setError(caught, 'Could not refresh your Google Sheet account.') }
    finally { setRefreshing(false) }
  }

  const disconnect = async () => {
    setBusy(true)
    try { setStatus(await bridge.request('google.disconnect', {})); ledger.clear(); setScreen('home') }
    catch (caught) { setError(caught, 'Could not disconnect Google.') }
    finally { setBusy(false) }
  }

  const importMeowJot = async (accountId: string, holdingId: string, priceCurrency: string) => {
    setBusy(true); setError(undefined)
    try {
      const result = await bridge.request('imports.meowjot', { accountId, holdingId, priceCurrency })
      setMeowJotImportResult(result)
      if (!result.cancelled) await reloadLedger()
    } catch (caught) { setError(caught, 'Could not import the MeowJot CSV.') }
    finally { setBusy(false) }
  }

  const rollbackSchema = async () => {
    setBusy(true); setError(undefined)
    try { await rollbackTo(1, true); await load({ skipMigrations: true }) }
    catch (caught) { setError(caught, 'Could not roll back the sheet.') }
    finally { setBusy(false) }
  }

  const loadSampleData = async () => {
    setBusy(true); setError(undefined)
    try {
      const accountIds = new Set((await bridge.request('accounts.list', {})).map(account => account.accountId))
      for (const [index, account] of sampleAccounts.entries()) if (!accountIds.has(account.accountId)) await bridge.request('accounts.create', { account: { ...account, order: index + 1 } })
      const holdingIds = new Set((await bridge.request('holdings.list', {})).map(holding => holding.holdingId))
      for (const holding of sampleHoldings) if (!holdingIds.has(holding.holdingId)) await bridge.request('holdings.create', { holding })
      await bridge.request('prices.append', { prices: samplePrices })
      // One call per group, so each group keeps its own id.
      for (const legs of sampleGroups) await bridge.request('transactions.createGroup', { legs: legs as unknown as Record<string, unknown>[] })
      await reloadLedger()
      setMonth('2026-11')
      setNotice('Sample data loaded.')
    } catch (caught) { setError(caught, 'Could not load sample data.') }
    finally { setBusy(false) }
  }

  const clearTestData = async () => {
    setBusy(true); setError(undefined)
    try {
      await bridge.request('testData.clear', {})
      await reloadLedger()
      await reloadLedgerTables()
      setNotice('Test data cleared.')
    } catch (caught) { setError(caught, 'Could not clear test data.') }
    finally { setBusy(false) }
  }

  if (compatibility === 'unsupported') return <main className="compatibility-screen" role="alert"><strong>This version needs the updated app</strong></main>
  if (compatibility === 'checking') return <LoadingScreen />
  if (sheetBlocked && !status?.sheetReady) return <main className="compatibility-screen" role="alert"><strong>This test build won't change this sheet</strong></main>
  if (upgrading) return <div className="schema-upgrading" role="status">Upgrading your sheet…</div>
  if (loading) return <LoadingScreen />
  if (status?.signedIn && status.spreadsheetTrashed) return <SpreadsheetRecoveryPage busy={busy} error={error?.message} onCreateNew={() => void recoverSpreadsheet('sheet.createReplacement')} onRestore={() => void recoverSpreadsheet('sheet.restore')} spreadsheetUrl={status.spreadsheetUrl} />
  if (status?.signedIn && status.schemaResetRequired) return <SchemaResetPage busy={busy} error={error?.message} onConfirm={() => void resetTransactions()} />
  if (!status?.signedIn || !status.sheetReady) return <>
    <SetupPage busy={busy} onConnect={() => void connect()} />
    {error && <ErrorToast error={error} onDismiss={() => setError(undefined)} />}
  </>

  const readOnly = status.readOnly
  const common = { busy, setError, setNotice }
  const scanReceipt = () => { if (!readOnly) setReceiptSourceOpen(true) }
  const openAccountSetup = (kind: 'account' | 'holding', accountId?: string) => {
    setAccountsReturnTo(screen)
    setAccountSetup({ kind, accountId })
    setScreen('accounts')
  }
  return (
    <div className={`phone-canvas screen-${screen}`} data-visual-ready="true">
      {skin.Background && <skin.Background />}
      {sheetBlocked && <div className="schema-readonly-banner" role="alert">This test build won't change this sheet</div>}
      {status.spreadsheetName && status.spreadsheetName !== 'NgernPaiNai_data' && <div className="test-sheet-badge" role="status">TEST DATA: {status.spreadsheetName}</div>}
      {readOnly && <div className="schema-readonly-banner" role="alert">{status.sheetSchemaMessage ?? `This sheet was created with format v${status.sheetSchemaVersion}. Update the app to make changes.`}</div>}
      {!readOnly && status.sheetSchemaVersion != null && status.sheetSchemaVersion < 2 && <div className="schema-readonly-banner" role="alert">Sheet upgrade is incomplete. Reopen the app to retry before making changes.</div>}
      {screen === 'home' && <HomePage categories={categories} data={data} loading={syncing} month={month} monthPickerOpenInitially={visualState === 'home-month-picker'} readOnly={readOnly} selected={selected}
        onAdd={openAdd} onAddAccount={() => { if (!readOnly) { setAccountEditId(undefined); setAccountsReturnTo('home'); setScreen('accounts') } }} onEditAccount={id => { if (!readOnly) { setAccountEditId(id); setAccountsReturnTo('home'); setScreen('accounts') } }} onOpenAccount={id => { setAccountDetailId(id); setScreen('account-detail') }} onMonthChange={changeMonth} onOpenGroup={openGroup} onOpenProfile={() => setScreen('profile')} onOpenSearch={() => setScreen('search')} onOpenSummary={() => setScreen('summary')} onSavePrices={savePrices} onScanReceipt={scanReceipt} onSelect={setSelected} />}
      {screen === 'profile' && <SettingsPage aiStatus={aiStatus} busy={busy} status={status} onAdd={openAdd} onDisconnect={() => void disconnect()} onHome={() => setScreen('home')} onImportMeowJot={() => { if (readOnly) return; setMeowJotImportResult(undefined); setScreen('meowjot-import') }} onLoadSampleData={() => void loadSampleData()} onClearTestData={() => void clearTestData()} onManageAccounts={() => { setAccountsReturnTo('profile'); setScreen('accounts') }} onManageAi={() => void manageAi()} onManageCategories={() => { if (!readOnly) setScreen('categories') }} onManageSheet={() => setScreen('sheet')} onManageTags={() => { if (!readOnly) { setTagManagerAdding(false); setScreen('tags') } }} onRollback={() => { if (!readOnly) void rollbackSchema() }} onScanReceipt={scanReceipt} onSummary={() => setScreen('summary')} />}
      {screen === 'accounts' && <AccountsManager accounts={data.accounts} holdings={data.holdings} groups={data.groups} initialCreate={accountSetup?.kind} initialHoldingAccountId={accountSetup?.accountId} initialEditAccountId={accountEditId} readOnly={readOnly} onBack={() => { setAccountEditId(undefined); setAccountSetup(undefined); setScreen(accountsReturnTo) }} onChanged={reloadLedgerTables} onError={setError} onNotice={setNotice} />}
      {screen === 'account-detail' && <Suspense fallback={<LazyFallback />}><AccountPage account={data.accounts.find(item => item.accountId === accountDetailId)} date={localDateValue()} pricing={data.pricing} onBack={() => setScreen('home')} /></Suspense>}
      {screen === 'sheet' && <GoogleSheetPage onBack={() => setScreen('profile')} onRefresh={() => void refreshSheetAccount()} refreshing={refreshing} status={status} />}
      {screen === 'meowjot-import' && <Suspense fallback={<LazyFallback />}><MeowJotImportPage accounts={data.accounts} holdings={data.holdings} busy={busy} onBack={() => setScreen('profile')} onImportTo={(accountId, holdingId, currency) => void importMeowJot(accountId, holdingId, currency)} onCreateAccount={() => openAccountSetup('account')} onCreateHolding={accountId => openAccountSetup('holding', accountId)} result={meowJotImportResult} /></Suspense>}
      {screen === 'summary' && <Suspense fallback={<LazyFallback />}><SummaryPage categories={categories} data={data} latestMonth={localDateValue().slice(0, 7)} loading={syncing} month={month} monthPickerOpenInitially={visualState === 'summary-month-picker'} readOnly={readOnly} onAdd={openAdd} onBack={() => setScreen('home')} onChangeMonth={changeMonth} onOpenGroup={openGroup} onOpenProfile={() => setScreen('profile')} onScanReceipt={scanReceipt} /></Suspense>}
      {screen === 'search' && <SearchPage categories={categories} fetchTransactions={async (utcMonths) => (await bridge.request('transactions.list', { utcMonths })).transactions.map(mapTransaction)} onBack={() => setScreen('home')} onEdit={openTransaction} visualKeyboard={visualState === 'search'} />}
      {screen === 'categories' && <CategoryManager {...common} categories={categories} initialType={visualState === 'categories-income' ? 'income' : 'expense'} onBack={() => setScreen('profile')} onChange={setCategories} />}
      {screen === 'tags' && <TagManager {...common} initialAdding={tagManagerAdding || visualState === 'add-tag'} onBack={() => { setTagManagerAdding(false); setScreen('profile') }} onChange={setTags} tags={tags} visualKeyboard={visualState === 'add-tag'} />}
      {receiptSourceOpen && <ReceiptSourceDialog onCancel={() => setReceiptSourceOpen(false)} onSelect={(source) => void selectReceiptSource(source)} />}
      {privacyAsk && <ConfirmDialog confirmLabel="ดำเนินการต่อ" message={`รูปใบเสร็จจะถูกส่งไปยัง ${privacyAsk.provider} เพื่ออ่านข้อมูล รูปจะไม่ถูกเก็บหลังประมวลผล`} title="ส่งรูปใบเสร็จให้ AI อ่าน?" onCancel={() => setPrivacyAsk(undefined)} onConfirm={() => void acceptPrivacy()} />}
      {receiptSelection && screen !== 'accounts' && <Suspense fallback={<LazyFallback />}><ReceiptImportModal accounts={data.accounts} holdings={data.holdings} onCreateAccount={() => openAccountSetup('account')} onCreateHolding={accountId => openAccountSetup('holding', accountId)} onClose={() => { setReceiptSelection(undefined); void reloadLedger() }} onEdit={(transaction) => openTransaction(transaction)} selection={receiptSelection} /></Suspense>}
      {entry && !readOnly && <LedgerForm accounts={data.accounts} categories={categories} group={entry.group} holdings={data.holdings} pricing={data.pricing} selectedAccount={selected} tags={tags} onClose={() => setEntry(undefined)} onError={saveError} onHoldingCreated={holding => ledger.setHoldings(current => [...current, holding])} onSaved={entrySaved} />}
      {notice && <div className="toast notice" role="status"><span>{notice}</span><button aria-label="Dismiss" className="toast-dismiss" onClick={() => setNotice(undefined)} type="button">Dismiss</button></div>}
      {error && <ErrorToast error={error} onDismiss={() => setError(undefined)} />}
    </div>
  )
}

import type { Category } from '../categories/model'
import { defaultCategoryDefinitions } from '../categories/defaultCategories'
import type { Tag } from '../tags/model'
import type { Transaction } from '../transactions/model'
import createRandomId from './createRandomId'
import { BridgeRequestError } from './createNativeBridge'
import type { BridgeClient, BridgeOperation, BridgeOperations } from './types'
import type { Account, Holding, Price } from './types'

const demoAccounts: Account[] = [
  { accountId: 'kbank', name: 'KBank', baseCurrency: 'THB', inDefaultBoundary: true, order: 1, archived: false },
  { accountId: 'truemoney', name: 'TrueMoney', baseCurrency: 'THB', inDefaultBoundary: true, order: 2, archived: false },
  { accountId: 'cash', name: 'Cash', baseCurrency: 'THB', inDefaultBoundary: true, order: 3, archived: false },
  { accountId: 'dime', name: 'Dime', baseCurrency: 'USD', inDefaultBoundary: false, order: 4, archived: false },
  { accountId: 'gold', name: 'Gold', baseCurrency: 'THB', inDefaultBoundary: false, order: 5, archived: false },
]
const demoHoldings: Holding[] = [
  { holdingId: 'kbank-cash-thb', accountId: 'kbank', symbol: 'THB', name: 'Cash', unit: '', priceCurrency: 'THB', assetClass: 'cash', archived: false },
  { holdingId: 'truemoney-cash-thb', accountId: 'truemoney', symbol: 'THB', name: 'Cash', unit: '', priceCurrency: 'THB', assetClass: 'cash', archived: false },
  { holdingId: 'cash-cash-thb', accountId: 'cash', symbol: 'THB', name: 'Cash', unit: '', priceCurrency: 'THB', assetClass: 'cash', archived: false },
  { holdingId: 'dime-cash-usd', accountId: 'dime', symbol: 'USD', name: 'USD cash', unit: '', priceCurrency: 'USD', assetClass: 'cash', archived: false },
  { holdingId: 'dime-nvda', accountId: 'dime', symbol: 'NVDA', name: 'NVIDIA', unit: 'share', priceCurrency: 'USD', assetClass: 'us_stock', archived: false },
  { holdingId: 'dime-voo', accountId: 'dime', symbol: 'VOO', name: 'Vanguard S&P 500', unit: 'share', priceCurrency: 'USD', assetClass: 'us_stock', archived: false },
  { holdingId: 'gold-bar', accountId: 'gold', symbol: 'GOLD', name: 'Gold bar', unit: 'baht-weight', priceCurrency: 'THB', assetClass: 'gold', archived: false },
]
const demoPrices: Price[] = [
  { date: '2026-01-01', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB', source: 'manual' },
  { date: '2026-10-01', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB', source: 'manual' },
  { date: '2026-11-20', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB', source: 'manual' },
  { date: '2026-11-20', holdingId: 'dime-nvda', price: 236, priceCurrency: 'USD', source: 'manual' },
  { date: '2026-11-20', holdingId: 'dime-voo', price: 512, priceCurrency: 'USD', source: 'manual' },
  { date: '2026-11-20', holdingId: 'gold-bar', price: 66000, priceCurrency: 'THB', source: 'manual' },
]
const demoLegs: Record<string, unknown>[] = [
  { id:'l1',groupId:'g-lunch',date:'2026-11-18',direction:'REMOVE',accountId:'kbank',holdingId:'kbank-cash-thb',qty:120,unitPrice:1,priceCurrency:'THB',category:'Food',note:'Lunch' },
  { id:'l2',groupId:'g-grab',date:'2026-11-17',direction:'REMOVE',accountId:'kbank',holdingId:'kbank-cash-thb',qty:185,unitPrice:1,priceCurrency:'THB',category:'Transport',note:'Grab' },
  { id:'l3',groupId:'g-salary',date:'2026-11-01',direction:'ADD',accountId:'kbank',holdingId:'kbank-cash-thb',qty:48000,unitPrice:1,priceCurrency:'THB',category:'Salary' },
  { id:'l4',groupId:'g-wallet',date:'2026-11-02',direction:'REMOVE',accountId:'kbank',holdingId:'kbank-cash-thb',qty:1000,unitPrice:1,priceCurrency:'THB' },
  { id:'l5',groupId:'g-wallet',date:'2026-11-02',direction:'ADD',accountId:'truemoney',holdingId:'truemoney-cash-thb',qty:1000,unitPrice:1,priceCurrency:'THB' },
  { id:'l6',groupId:'g-topup',date:'2026-11-03',direction:'REMOVE',accountId:'kbank',holdingId:'kbank-cash-thb',qty:3500,unitPrice:1,priceCurrency:'THB' },
  { id:'l7',groupId:'g-topup',date:'2026-11-03',direction:'ADD',accountId:'dime',holdingId:'dime-cash-usd',qty:100,unitPrice:35,priceCurrency:'THB' },
  { id:'l8',groupId:'g-nvda',date:'2026-11-04',direction:'REMOVE',accountId:'dime',holdingId:'dime-cash-usd',qty:100,unitPrice:1,priceCurrency:'USD' },
  { id:'l9',groupId:'g-nvda',date:'2026-11-04',direction:'ADD',accountId:'dime',holdingId:'dime-nvda',qty:.5,unitPrice:200,priceCurrency:'USD' },
  { id:'l10',groupId:'g-nvda',date:'2026-12-01',direction:'REMOVE',accountId:'dime',holdingId:'dime-cash-usd',qty:.15,unitPrice:1,priceCurrency:'USD',category:'Fees' },
  { id:'l11',groupId:'g-dividend',date:'2026-12-01',note:'VOO',direction:'ADD',accountId:'dime',holdingId:'dime-cash-usd',qty:2,unitPrice:1,priceCurrency:'USD',category:'Dividend' },
  { id:'l12',groupId:'g-dividend',date:'2026-12-01',note:'VOO',direction:'REMOVE',accountId:'dime',holdingId:'dime-cash-usd',qty:.3,unitPrice:1,priceCurrency:'USD',category:'Tax' },
  { id:'l13',groupId:'g-gold',date:'2026-11-06',direction:'REMOVE',accountId:'kbank',holdingId:'kbank-cash-thb',qty:2505,unitPrice:1,priceCurrency:'THB' },
  { id:'l14',groupId:'g-gold',date:'2026-11-06',direction:'ADD',accountId:'gold',holdingId:'gold-bar',qty:.04,unitPrice:62625,priceCurrency:'THB' },
  { id:'l15',groupId:'g-dime-opening',date:'2026-10-01',direction:'ADD',accountId:'dime',holdingId:'dime-cash-usd',qty:600,unitPrice:35,priceCurrency:'THB',category:null },
  { id:'l16',groupId:'g-voo',date:'2026-11-08',direction:'REMOVE',accountId:'dime',holdingId:'dime-cash-usd',qty:576,unitPrice:1,priceCurrency:'USD',category:null },
  { id:'l17',groupId:'g-voo',date:'2026-11-08',direction:'ADD',accountId:'dime',holdingId:'dime-voo',qty:1.2,unitPrice:480,priceCurrency:'USD',category:null },
  { id:'l18',groupId:'g-dec-adjust',date:'2026-12-01',direction:'ADD',accountId:'kbank',holdingId:'kbank-cash-thb',qty:2500,unitPrice:1,priceCurrency:'THB',category:null },
  { id:'l19',groupId:'g-dec-adjust-dime',date:'2026-12-01',direction:'ADD',accountId:'dime',holdingId:'dime-cash-usd',qty:20,unitPrice:35,priceCurrency:'THB',category:null },
  ...Array.from({ length: 5 }, (_, i) => ({ id:`l${20+i}`,groupId:`g-sample-${i}`,date:`2026-11-${String(8+i).padStart(2,'0')}`,direction:'REMOVE',accountId:'kbank',holdingId:'kbank-cash-thb',qty:45+i*10,unitPrice:1,priceCurrency:'THB',category:['Food','Transport','Shopping','Bills','Health'][i] })),
]

const iso = new URLSearchParams(window.location.search).has('visual') ? '2026-09-20T12:00:00.000Z' : new Date().toISOString()
const today = iso.slice(0, 10)
const previousDayDate = new Date(iso)
previousDayDate.setUTCDate(previousDayDate.getUTCDate() - 1)
const previousDay = previousDayDate.toISOString().slice(0, 10)
const seedCategories: Category[] = defaultCategoryDefinitions.map((definition) => ({
  ...definition, isDefault: true, createdAt: iso, updatedAt: iso,
}))
const seedTags: Tag[] = [{ id: 'tag-1', name: 'Monthly', createdAt: iso, updatedAt: iso }]
const seedTransactions: Transaction[] = [
  { id: 'mock-1', date: today, time: '05:30:00', type: 'expense', category: 'Food', tag: null, amount: 120, note: 'Lunch with May', destination: null, transactionNumber: null, source: 'manual', dateInferred: false, createdAt: iso, updatedAt: iso },
  { id: 'mock-2', date: `${today.slice(0, 7)}-01`, time: '02:00:00', type: 'income', category: 'Salary', tag: 'Monthly', amount: 48000, note: 'Monthly salary', destination: null, transactionNumber: null, source: 'manual', dateInferred: false, createdAt: iso, updatedAt: iso },
  { id: 'mock-3', date: today, time: '01:15:00', type: 'expense', category: 'Transport', tag: null, amount: 65, note: 'Train', destination: null, transactionNumber: null, source: 'manual', dateInferred: false, createdAt: iso, updatedAt: iso },
  { id: 'mock-4', date: today, time: '00:30:00', type: 'transfer', category: 'Transfer', tag: null, amount: 1000, note: 'To savings', destination: null, transactionNumber: null, source: 'manual', dateInferred: false, createdAt: iso, updatedAt: iso },
]
const seedHomeHistory: Transaction[] = [
  { id: 'mock-7', date: today, time: '06:00:00', type: 'income', category: 'Refunds', tag: null, amount: 6383.62, note: 'AIMET refund', destination: null, transactionNumber: null, source: 'manual', dateInferred: false, createdAt: iso, updatedAt: iso },
  { id: 'mock-8', date: previousDay, time: '05:15:00', type: 'expense', category: 'Food', tag: null, amount: 891, note: 'Dinner', destination: null, transactionNumber: null, source: 'manual', dateInferred: false, createdAt: iso, updatedAt: iso },
  { id: 'mock-5', date: previousDay, time: '04:45:00', type: 'transfer', category: 'Transfer', tag: null, amount: 3000, note: 'Move to emergency fund', destination: null, transactionNumber: null, source: 'manual', dateInferred: false, createdAt: iso, updatedAt: iso },
  { id: 'mock-6', date: previousDay, time: '03:20:00', type: 'transfer', category: 'Transfer', tag: null, amount: 1500, note: 'Set aside for bills', destination: null, transactionNumber: null, source: 'manual', dateInferred: false, createdAt: iso, updatedAt: iso },
]

/** Browser-only in-memory bridge for interface development and screenshots. */
export default function createMockBridge(): BridgeClient {
  const visualState = new URLSearchParams(window.location.search).get('visual')
  let signedIn = true
  let spreadsheetTrashed = visualState === 'sheet-trash'
  let sheetReady = !spreadsheetTrashed
  let spreadsheetId = 'demo-sheet-id'
  let transactions = [...seedTransactions, ...(visualState?.startsWith('home-') ? seedHomeHistory : [])]
  let categories = [...seedCategories]
  let tags = [...seedTags]
  let accounts = visualState === 'empty-accounts' ? [] : [...demoAccounts]
  let holdings = visualState === 'empty-accounts' ? [] : [...demoHoldings]
  let prices = [...demoPrices]
  let legs = [...demoLegs]
  let schemaVersion = visualState === 'readonly' ? 5 : 4
  let migrationLocked = false
  let migrationLockToken: string | undefined
  let aiConfigured = true
  let privacyNoticeSeen = true
  const status = () => ({
    signedIn,
    sheetReady,
    spreadsheetTrashed,
    accountEmail: signedIn ? 'demo@gmail.com' : undefined,
    spreadsheetName: sheetReady || spreadsheetTrashed ? (new URLSearchParams(window.location.search).get('testSheet') ?? 'NgernPaiNai_data') : undefined,
    sheetSchemaVersion: schemaVersion,
    readOnly: schemaVersion > 4,
    spreadsheetUrl: sheetReady || spreadsheetTrashed ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : undefined,
  })
  const stamp = () => new Date().toISOString()

  return {
    async request<Operation extends BridgeOperation>(operation: Operation, payload: BridgeOperations[Operation]['payload']): Promise<BridgeOperations[Operation]['result']> {
      await new Promise((resolve) => window.setTimeout(resolve, 80))
      const writes = operation.startsWith('transactions.create') || operation.startsWith('transactions.update') || operation.startsWith('transactions.delete') || operation.startsWith('accounts.create') || operation.startsWith('accounts.update') || operation.startsWith('holdings.create') || operation.startsWith('holdings.update') || operation.startsWith('categories.create') || operation.startsWith('categories.update') || operation.startsWith('categories.delete') || operation.startsWith('tags.create') || operation.startsWith('tags.update') || operation.startsWith('tags.delete') || operation === 'prices.append' || operation === 'imports.meowjot' || operation === 'receipts.process' || operation === 'schema.acquireLock' || operation === 'schema.releaseLock' || operation === 'schema.setVersion' || operation === 'sheet.writeWorkbook'
      if (schemaVersion > 4 && writes) throw new BridgeRequestError('UPDATE_REQUIRED', 'This sheet uses a newer schema. Update the app to make changes.', undefined, operation)
      if (schemaVersion < 4 && (operation.startsWith('transactions.') || operation.startsWith('accounts.') || operation.startsWith('holdings.') || operation.startsWith('categories.') || operation.startsWith('tags.') || operation === 'prices.append' || operation === 'imports.meowjot' || operation === 'receipts.process')) throw new BridgeRequestError('MIGRATION_REQUIRED', 'Upgrade your sheet before making changes.', undefined, operation)
      let result: unknown
      switch (operation) {
        case 'app.getStatus': result = status(); break
        case 'google.signIn': signedIn = true; result = status(); break
        case 'google.disconnect': signedIn = false; sheetReady = false; spreadsheetTrashed = false; result = status(); break
        case 'sheet.bootstrap': result = status(); break
        case 'sheet.restore': spreadsheetTrashed = false; sheetReady = true; result = status(); break
        case 'sheet.createReplacement': {
          spreadsheetTrashed = false; sheetReady = true; spreadsheetId = 'replacement-sheet-id'; transactions = []; tags = []; result = status(); break
        }
        case 'sheet.resetTransactions': transactions = []; result = status(); break
        case 'schema.getInfo': result = { version: schemaVersion, latest: 4, locked: migrationLocked, lockToken: migrationLockToken }; break
        case 'schema.acquireLock': { const acquired = !migrationLocked; migrationLocked = acquired; migrationLockToken = acquired ? createRandomId() : migrationLockToken; result = { acquired, lockToken: acquired ? migrationLockToken : undefined, lockedAt: acquired ? stamp() : undefined }; break }
        case 'schema.releaseLock': { const token = (payload as BridgeOperations['schema.releaseLock']['payload']).lockToken; if (token === migrationLockToken) { migrationLocked = false; migrationLockToken = undefined }; result = { released: true }; break }
        case 'schema.setVersion': schemaVersion = (payload as BridgeOperations['schema.setVersion']['payload']).version; result = { version: schemaVersion }; break
        case 'sheet.backupCopy': result = { url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/copy` }; break
        case 'sheet.listTabs': {
          // Like the native gateway: one Transactions_YYYY_MM tab per month that holds rows.
          const months = new Set([...transactions.map(item => item.date), ...legs.map(item => String(item.date ?? ''))].filter(date => /^\d{4}-\d{2}/.test(date)).map(date => `Transactions_${date.slice(0, 4)}_${date.slice(5, 7)}`))
          result = ['_Metadata', 'Categories', 'Tags', ...[...months].sort(), 'Accounts', 'Holdings', 'Prices']
          break
        }
        case 'sheet.readWorkbook': result = { sheets: {} }; break
        case 'sheet.writeWorkbook': result = { written: Object.keys((payload as BridgeOperations['sheet.writeWorkbook']['payload']).workbook.sheets) }; break
        case 'transactions.createGroup': { const group = (payload as BridgeOperations['transactions.createGroup']['payload']).legs.map(leg => ({ id: createRandomId(), ...leg })); legs = [...legs, ...group]; result = { legs: group }; break }
        case 'transactions.updateGroup': { const { groupId, legs: updated } = payload as BridgeOperations['transactions.updateGroup']['payload']; legs = [...legs.filter(leg => leg.groupId !== groupId), ...updated]; result = { legs: updated }; break }
        case 'transactions.deleteGroup': { const { groupId } = payload as BridgeOperations['transactions.deleteGroup']['payload']; legs = legs.filter(leg => leg.groupId !== groupId); result = { groupId }; break }
        case 'accounts.list': result = [...accounts]; break
        case 'accounts.create': { const account = { ...(payload as BridgeOperations['accounts.create']['payload']).account, accountId: createRandomId() } as Account; accounts = [...accounts, account]; result = account; break }
        case 'accounts.update': { const update = payload as BridgeOperations['accounts.update']['payload']; accounts = accounts.map(item => item.accountId === update.accountId ? { ...item, ...update.account } : item); result = accounts.find(item => item.accountId === update.accountId); break }
        case 'holdings.list': result = [...holdings]; break
        case 'holdings.create': { const holding = { ...(payload as BridgeOperations['holdings.create']['payload']).holding, holdingId: createRandomId() } as Holding; holdings = [...holdings, holding]; result = holding; break }
        case 'holdings.update': { const update = payload as BridgeOperations['holdings.update']['payload']; holdings = holdings.map(item => item.holdingId === update.holdingId ? { ...item, ...update.holding } : item); result = holdings.find(item => item.holdingId === update.holdingId); break }
        case 'prices.list': { const ids = (payload as BridgeOperations['prices.list']['payload']).holdingIds; result = prices.filter(price => !ids || ids.includes(price.holdingId)); break }
        case 'prices.append': { const added = (payload as BridgeOperations['prices.append']['payload']).prices; prices = [...prices, ...added]; result = { appended: added.length }; break }
        case 'ai.getStatus': result = { provider: 'openai', providerName: 'OpenAI', configured: aiConfigured, verified: aiConfigured, model: 'gpt-6-luna', privacyNoticeSeen }; break
        case 'ai.openSettings': aiConfigured = true; result = { provider: 'openai', providerName: 'OpenAI', configured: true, verified: true, model: 'gpt-6-luna', privacyNoticeSeen }; break
        case 'receipts.acceptPrivacy': privacyNoticeSeen = true; result = { accepted: true }; break
        case 'receipts.pick': {
          const source = (payload as BridgeOperations['receipts.pick']['payload']).source
          result = { cancelled: false, batchId: 'mock-batch', images: source === 'camera' ? [{ id: 'receipt-1', name: 'receipt.jpg' }] : [{ id: 'receipt-1', name: 'receipt-1.jpg' }, { id: 'receipt-2', name: 'receipt-2.jpg' }] }
          break
        }
        case 'receipts.process': {
          const { imageId } = payload as BridgeOperations['receipts.process']['payload']
          const transaction: Transaction = { id: `mock-${imageId}`, groupId: `mock-${imageId}`, direction: 'REMOVE', accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: imageId === 'receipt-1' ? 245 : 89, unitPrice: 1, priceCurrency: 'THB', evidenceUrl: null, date: today, time: '05:30:00', type: 'expense', category: null, tag: null, amount: imageId === 'receipt-1' ? 245 : 89, note: 'อาหารและเครื่องดื่ม', destination: 'ร้านตัวอย่าง', transactionNumber: `TX-${imageId}`, source: 'receipt_ai', dateInferred: false, createdAt: stamp(), updatedAt: stamp() }
          if (visualState === 'receipt-results' && imageId === 'receipt-2') {
            result = { status: 'duplicate', transaction: seedTransactions[0], warnings: [] }
            break
          }
          if (visualState === 'receipt-results' && imageId === 'receipt-3') {
            result = { status: 'failed', message: 'อ่านยอดเงินรวมสุทธิเป็นบาทไม่ได้', requestId: 'req_demo', warnings: [] }
            break
          }
          transactions = [transaction, ...transactions]
          result = { status: 'added', transaction, warnings: [] }
          break
        }
        case 'receipts.cancel': result = { cancelled: true }; break
        case 'receipts.discard': result = { discarded: true }; break
        case 'receipts.takeInterrupted': result = { completed: 0 }; break
        case 'imports.meowjot': result = { cancelled: false, fileName: 'meowjot-export.csv', sourceRows: 476, imported: 462, duplicates: 9, skippedZeroAmount: 5 }; break
        case 'transactions.list': {
          const months = (payload as BridgeOperations['transactions.list']['payload']).utcMonths
          if (!months.length || months.length > 12) throw new BridgeRequestError('INVALID_REQUEST', 'Check the details and try again.', { message: 'Invalid month range.' }, 'transactions.list')
          const legacy = transactions.filter((item) => months.includes(item.date.slice(0, 7).replace('-', '_')))
          const grouped = legs.filter((item) => typeof item.date === 'string' && months.includes(String(item.date).slice(0, 7).replace('-', '_'))).map((item) => {
            const row = item as Record<string, unknown>
            const amount = Math.max(0.01, Number(row.amount ?? Number(row.qty ?? 0) * Number(row.unitPrice ?? 1)))
            const category = typeof row.category === 'string' && row.category ? row.category : null
            return { ...row, amount, type: category === 'Fees' || category === 'Tax' || row.direction === 'REMOVE' ? 'expense' : 'income', category, time: String(row.time ?? '12:00:00'), tag: null, destination: null, transactionNumber: null, source: 'manual', dateInferred: false, createdAt: iso, updatedAt: iso }
          }) as Transaction[]
          result = { transactions: [...legacy, ...grouped], skippedRows: 0 }
          break
        }
        case 'transactions.create': {
          const input = (payload as BridgeOperations['transactions.create']['payload']).transaction
          if (visualState === 'add-expense-create-error') {
            await new Promise((resolve) => window.setTimeout(resolve, 320))
            throw new BridgeRequestError('MOCK_ERROR', 'Could not create transaction.', undefined, operation)
          }
          const id = createRandomId()
          const transaction = { ...input, id, groupId: id, direction: input.type === 'income' ? 'ADD' as const : 'REMOVE' as const, accountId: input.accountId ?? 'kbank', holdingId: input.holdingId ?? 'kbank-cash-thb', qty: input.qty ?? input.amount, unitPrice: input.unitPrice ?? 1, priceCurrency: input.priceCurrency ?? 'THB', evidenceUrl: null, createdAt: stamp(), updatedAt: stamp() }
          transactions = [transaction, ...transactions]; result = transaction; break
        }
        case 'transactions.update': {
          const update = payload as BridgeOperations['transactions.update']['payload']
          if (visualState === 'edit-transaction-update-error') {
            await new Promise((resolve) => window.setTimeout(resolve, 320))
            throw new BridgeRequestError('MOCK_ERROR', 'Could not update transaction.', undefined, operation)
          }
          const old = transactions.find((item) => item.id === update.id)
          if (!old) throw new BridgeRequestError('MOCK_ERROR', 'Transaction not found.', undefined, operation)
          const transaction = { ...old, ...update.transaction, groupId: update.transaction.groupId ?? old.groupId ?? old.id, direction: update.transaction.direction ?? (update.transaction.type === 'income' ? 'ADD' as const : 'REMOVE' as const), accountId: update.transaction.accountId ?? old.accountId ?? 'kbank', holdingId: update.transaction.holdingId ?? old.holdingId ?? 'kbank-cash-thb', qty: update.transaction.qty ?? update.transaction.amount, unitPrice: update.transaction.unitPrice ?? old.unitPrice ?? 1, priceCurrency: update.transaction.priceCurrency ?? old.priceCurrency ?? 'THB', evidenceUrl: update.transaction.evidenceUrl ?? old.evidenceUrl ?? null, updatedAt: stamp() }
          transactions = transactions.map((item) => item.id === update.id ? transaction : item); result = transaction; break
        }
        case 'transactions.delete': {
          const { id } = payload as BridgeOperations['transactions.delete']['payload']
          if (visualState === 'edit-transaction-delete-error') {
            await new Promise((resolve) => window.setTimeout(resolve, 320))
            throw new BridgeRequestError('MOCK_ERROR', 'Could not delete transaction.', undefined, operation)
          }
          transactions = transactions.filter((item) => item.id !== id); result = { id }; break
        }
        case 'categories.list': result = [...categories]; break
        case 'categories.create': {
          const input = (payload as BridgeOperations['categories.create']['payload']).category
          const category = { ...input, id: createRandomId(), isDefault: false, createdAt: stamp(), updatedAt: stamp() }
          categories = [...categories, category]; result = category; break
        }
        case 'categories.update': {
          const update = payload as BridgeOperations['categories.update']['payload']
          const old = categories.find((item) => item.id === update.id)
          if (!old || old.isDefault) throw new BridgeRequestError('MOCK_ERROR', 'Default categories cannot be changed.', undefined, operation)
          const category = { ...old, ...update.category, updatedAt: stamp() }
          categories = categories.map((item) => item.id === update.id ? category : item); result = category; break
        }
        case 'categories.delete': {
          const { id } = payload as BridgeOperations['categories.delete']['payload']
          categories = categories.filter((item) => item.id !== id); result = { id }; break
        }
        case 'tags.list': result = [...tags]; break
        case 'tags.create': {
          const input = (payload as BridgeOperations['tags.create']['payload']).tag
          const tag = { ...input, id: createRandomId(), createdAt: stamp(), updatedAt: stamp() }
          tags = [...tags, tag]; result = tag; break
        }
        case 'tags.update': {
          const update = payload as BridgeOperations['tags.update']['payload']
          const old = tags.find((item) => item.id === update.id)
          if (!old) throw new BridgeRequestError('MOCK_ERROR', 'Tag not found.', undefined, operation)
          const tag = { ...old, ...update.tag, updatedAt: stamp() }
          tags = tags.map((item) => item.id === update.id ? tag : item); result = tag; break
        }
        case 'tags.delete': {
          const { id } = payload as BridgeOperations['tags.delete']['payload']
          tags = tags.filter((item) => item.id !== id); result = { id }; break
        }
      }
      return result as BridgeOperations[Operation]['result']
    },
  }
}

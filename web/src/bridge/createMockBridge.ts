import type { Category } from '../categories/model'
import { defaultCategoryDefinitions } from '../categories/defaultCategories'
import type { Tag } from '../tags/model'
import type { Transaction } from '../transactions/model'
import createRandomId from './createRandomId'
import { BridgeRequestError } from './createNativeBridge'
import type { BridgeClient, BridgeOperation, BridgeOperations } from './types'
import type { Account, Holding, Price } from './types'
import { sampleAccounts, sampleGroups, sampleHoldings, samplePrices } from '../ledger/sampleData'

// The demo ledger is the same sample data the Settings loader writes to a test sheet.
const demoAccounts: Account[] = sampleAccounts.map((account, index) => ({ ...account, order: index + 1 }))
const demoHoldings: Holding[] = [...sampleHoldings]
const demoPrices: Price[] = [...samplePrices]
const demoLegs: Record<string, unknown>[] = sampleGroups.flatMap((group, groupIndex) => group.map((leg, index) => ({ ...leg, id: `l${groupIndex}-${index}`, groupId: `g-sample-${groupIndex}` })))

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
  // Legacy single rows only appear in visual-QA states; the default mock is the sample ledger.
  let transactions = visualState ? [...seedTransactions, ...(visualState.startsWith('home-') ? seedHomeHistory : [])] : []
  let categories = [...seedCategories]
  let tags = [...seedTags]
  let accounts = visualState === 'empty-accounts' ? [] : [...demoAccounts]
  let holdings = visualState === 'empty-accounts' ? [] : [...demoHoldings]
  let prices = [...demoPrices]
  let legs = [...demoLegs]
  let schemaVersion = visualState === 'readonly' ? 6 : 5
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
    readOnly: schemaVersion > 5,
    spreadsheetUrl: sheetReady || spreadsheetTrashed ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : undefined,
  })
  const stamp = () => new Date().toISOString()

  return {
    async request<Operation extends BridgeOperation>(operation: Operation, payload: BridgeOperations[Operation]['payload']): Promise<BridgeOperations[Operation]['result']> {
      await new Promise((resolve) => window.setTimeout(resolve, 80))
      const writes = operation === 'testData.clear' || operation.startsWith('transactions.create') || operation.startsWith('transactions.update') || operation.startsWith('transactions.delete') || operation.startsWith('accounts.create') || operation.startsWith('accounts.update') || operation.startsWith('accounts.delete') || operation === 'accounts.reorder' || operation.startsWith('holdings.create') || operation.startsWith('holdings.update') || operation.startsWith('holdings.delete') || operation.startsWith('categories.create') || operation.startsWith('categories.update') || operation.startsWith('categories.delete') || operation.startsWith('tags.create') || operation.startsWith('tags.update') || operation.startsWith('tags.delete') || operation === 'prices.append' || operation === 'imports.meowjot' || operation === 'receipts.process' || operation === 'schema.acquireLock' || operation === 'schema.releaseLock' || operation === 'schema.setVersion' || operation === 'sheet.writeWorkbook'
      if (schemaVersion > 5 && writes) throw new BridgeRequestError('UPDATE_REQUIRED', 'This sheet uses a newer schema. Update the app to make changes.', undefined, operation)
      if (schemaVersion < 5 && (operation.startsWith('transactions.') || operation.startsWith('accounts.') || operation.startsWith('holdings.') || operation.startsWith('categories.') || operation.startsWith('tags.') || operation === 'prices.append' || operation === 'imports.meowjot' || operation === 'receipts.process')) throw new BridgeRequestError('MIGRATION_REQUIRED', 'Upgrade your sheet before making changes.', undefined, operation)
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
        case 'testData.clear': {
          if (!status().spreadsheetName?.includes('TEST')) throw new BridgeRequestError('INVALID_REQUEST', 'Clearing data is only allowed on the configured TEST sheet.', undefined, operation)
          transactions = []; legs = []; accounts = []; holdings = []; prices = []
          result = { cleared: true }; break
        }
        case 'schema.getInfo': result = { version: schemaVersion, latest: 5, locked: migrationLocked, lockToken: migrationLockToken }; break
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
        case 'data.initialTables': result = { accounts: [...accounts], holdings: [...holdings], prices: [...prices], categories: [...categories], tags: [...tags] }; break
        case 'sheet.readWorkbook': result = { sheets: {} }; break
        case 'sheet.writeWorkbook': result = { written: Object.keys((payload as BridgeOperations['sheet.writeWorkbook']['payload']).workbook.sheets) }; break
        case 'transactions.createGroup': { if (visualState === 'add-expense-create-error') { await new Promise((resolve) => window.setTimeout(resolve, 320)); throw new BridgeRequestError('MOCK_ERROR', 'Could not create transaction.', undefined, operation) } const { legs: input, prices: addedPrices = [] } = payload as BridgeOperations['transactions.createGroup']['payload']; const groupId = createRandomId(); const group = input.map(leg => ({ ...leg, id: createRandomId(), groupId, type: leg.direction === 'ADD' ? 'income' : 'expense', amount: Number(leg.qty ?? 0) * Number(leg.unitPrice ?? 1), time: leg.time ?? '00:00:00', tag: leg.tag ?? null, destination: String(leg.destination ?? '').startsWith('cost:') ? null : leg.destination ?? null, costLabel: String(leg.destination ?? '').startsWith('cost:') ? String(leg.destination).slice(5) || 'Fee' : null, merchant: String(leg.destination ?? '').startsWith('cost:') ? null : leg.destination ?? null, transactionNumber: leg.transactionNumber ?? null, source: leg.source === 'receipt_ai' ? 'receipt_ai' : 'manual', dateInferred: leg.dateInferred === true, createdAt: stamp(), updatedAt: stamp() })); legs = [...legs, ...group]; prices = [...prices, ...addedPrices]; result = { legs: group }; break }
        case 'transactions.updateGroup': { if (visualState === 'edit-transaction-update-error') { await new Promise((resolve) => window.setTimeout(resolve, 320)); throw new BridgeRequestError('MOCK_ERROR', 'Could not update transaction.', undefined, operation) } const { groupId, legs: updated, prices: addedPrices = [] } = payload as BridgeOperations['transactions.updateGroup']['payload']; const group = updated.map(leg => ({ ...leg, id: createRandomId(), groupId, type: leg.direction === 'ADD' ? 'income' : 'expense', amount: Number(leg.qty ?? 0) * Number(leg.unitPrice ?? 1), time: leg.time ?? '00:00:00', tag: leg.tag ?? null, destination: String(leg.destination ?? '').startsWith('cost:') ? null : leg.destination ?? null, costLabel: String(leg.destination ?? '').startsWith('cost:') ? String(leg.destination).slice(5) || 'Fee' : null, merchant: String(leg.destination ?? '').startsWith('cost:') ? null : leg.destination ?? null, transactionNumber: leg.transactionNumber ?? null, source: leg.source === 'receipt_ai' ? 'receipt_ai' : 'manual', dateInferred: leg.dateInferred === true, createdAt: stamp(), updatedAt: stamp() })); legs = [...legs.filter(leg => leg.groupId !== groupId), ...group]; transactions = transactions.filter(item => (item.groupId || item.id) !== groupId); prices = [...prices, ...addedPrices]; result = { legs: group }; break }
        case 'transactions.deleteGroup': { if (visualState === 'edit-transaction-delete-error') { await new Promise((resolve) => window.setTimeout(resolve, 320)); throw new BridgeRequestError('MOCK_ERROR', 'Could not delete transaction.', undefined, operation) } const { groupId } = payload as BridgeOperations['transactions.deleteGroup']['payload']; legs = legs.filter(leg => leg.groupId !== groupId); transactions = transactions.filter(item => (item.groupId || item.id) !== groupId); result = { groupId }; break }
        case 'accounts.list': result = [...accounts]; break
        case 'accounts.create': { const input = (payload as BridgeOperations['accounts.create']['payload']).account; const base = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'account'; let accountId = input.accountId ?? base; let suffix = 2; while (accounts.some(item => item.accountId === accountId)) accountId = `${base}-${suffix++}`; const account = { ...input, accountId } as Account; accounts = [...accounts, account]; result = account; break }
        case 'accounts.update': { const update = payload as BridgeOperations['accounts.update']['payload']; accounts = accounts.map(item => item.accountId === update.accountId ? { ...item, ...update.account } : item); result = accounts.find(item => item.accountId === update.accountId); break }
        case 'accounts.reorder': { const { accountIds } = payload as BridgeOperations['accounts.reorder']['payload']; const order = new Map(accountIds.map((id, index) => [id, index + 1])); accounts = accounts.map(item => ({ ...item, order: order.get(item.accountId) ?? item.order })); result = { reordered: true }; break }
        case 'accounts.delete': {
          const { accountId } = payload as BridgeOperations['accounts.delete']['payload']
          const holdingIds = new Set(holdings.filter(item => item.accountId === accountId).map(item => item.holdingId))
          const referenced = [...legs, ...transactions].filter(item => item.accountId === accountId || holdingIds.has(String(item.holdingId ?? '')))
          if (referenced.length) throw new BridgeRequestError('IN_USE', 'This account has transactions and cannot be deleted.', { count: referenced.length }, operation)
          accounts = accounts.filter(item => item.accountId !== accountId)
          holdings = holdings.filter(item => item.accountId !== accountId)
          result = { accountId }
          break
        }
        case 'holdings.list': result = [...holdings]; break
        case 'holdings.create': { const input = (payload as BridgeOperations['holdings.create']['payload']).holding; const accountCurrency = accounts.find(item => item.accountId === input.accountId)?.baseCurrency ?? 'THB'; const holding = { ...input, holdingId: input.holdingId ?? createRandomId(), trackProfit: input.trackProfit ?? !(input.unit === '' && input.priceCurrency.toUpperCase() === accountCurrency.toUpperCase()) } as Holding; holdings = [...holdings, holding]; result = holding; break }
        case 'holdings.update': { const update = payload as BridgeOperations['holdings.update']['payload']; holdings = holdings.map(item => item.holdingId === update.holdingId ? { ...item, ...update.holding } : item); result = holdings.find(item => item.holdingId === update.holdingId); break }
        case 'holdings.delete': {
          const { holdingId } = payload as BridgeOperations['holdings.delete']['payload']
          const referenced = [...legs, ...transactions].filter(item => item.holdingId === holdingId)
          if (referenced.length) throw new BridgeRequestError('IN_USE', 'This holding has transactions and cannot be deleted.', { count: referenced.length }, operation)
          holdings = holdings.filter(item => item.holdingId !== holdingId)
          result = { holdingId }
          break
        }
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
          const { imageId, accountId, holdingId } = payload as BridgeOperations['receipts.process']['payload']
          const receiptInstant = new Date(Date.now() - 60 * 60 * 1000)
          const transaction: Transaction = { id: `mock-${imageId}`, groupId: `mock-${imageId}`, direction: 'REMOVE', accountId, holdingId, qty: imageId === 'receipt-1' ? 245 : 89, unitPrice: 1, priceCurrency: 'THB', evidenceUrl: null, date: receiptInstant.toISOString().slice(0, 10), time: receiptInstant.toISOString().slice(11, 19), type: 'expense', category: null, tag: null, amount: imageId === 'receipt-1' ? 245 : 89, note: 'อาหารและเครื่องดื่ม', destination: 'ร้านตัวอย่าง', transactionNumber: `TX-${imageId}`, source: 'receipt_ai', dateInferred: false, createdAt: stamp(), updatedAt: stamp() }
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
        case 'imports.meowjot': { const { accountId, holdingId } = payload as BridgeOperations['imports.meowjot']['payload']; void accountId; void holdingId; result = { cancelled: false, fileName: 'meowjot-export.csv', sourceRows: 476, imported: 462, duplicates: 9, skippedZeroAmount: 5 }; break }
        case 'transactions.list': {
          const months = (payload as BridgeOperations['transactions.list']['payload']).utcMonths
          if (!months.length || months.length > 12) throw new BridgeRequestError('INVALID_REQUEST', 'Check the details and try again.', { message: 'Invalid month range.' }, 'transactions.list')
          const legacy = transactions.filter((item) => months.includes(item.date.slice(0, 7).replace('-', '_')))
          const grouped = legs.filter((item) => typeof item.date === 'string' && months.includes(String(item.date).slice(0, 7).replace('-', '_'))).map((item) => {
            const row = item as Record<string, unknown>
            const amount = Number(row.qty ?? row.amount ?? 0) * Number(row.unitPrice ?? 1)
            const category = typeof row.category === 'string' && row.category ? row.category : null
            return { ...row, amount, type: row.direction === 'ADD' ? 'income' : 'expense', category, time: String(row.time ?? '00:00:00'), tag: row.tag ?? null, destination: row.destination ?? null, transactionNumber: row.transactionNumber ?? null, source: row.source ?? 'manual', dateInferred: false, createdAt: row.createdAt ?? iso, updatedAt: row.updatedAt ?? iso }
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

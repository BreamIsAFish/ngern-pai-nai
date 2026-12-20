import type { Transaction, TransactionInput } from '../transactions/model'
import type { Category, CategoryInput } from '../categories/model'
import type { Tag, TagInput } from '../tags/model'

export interface AppStatus {
  signedIn: boolean
  sheetReady: boolean
  accountEmail?: string
  spreadsheetName?: string
  spreadsheetTrashed?: boolean
  spreadsheetUrl?: string
  schemaResetRequired?: boolean
  readOnly?: boolean
  sheetSchemaVersion?: number
  sheetSchemaMessage?: string
}

export interface AppCapabilities { ledgerVersion: number; configuredSheetTitle?: string }

export interface Account { accountId: string; name: string; baseCurrency: string; inDefaultBoundary: boolean; order: number; archived: boolean }
export interface Holding { holdingId: string; accountId: string | null; name: string; unit: string; priceCurrency: string; archived: boolean; trackProfit: boolean }
export interface Price { date: string; holdingId: string; price: number; priceCurrency: string; source: 'trade' | 'manual' }
export interface WorkbookSnapshot { sheets: Record<string, string[][]> }

export interface AiStatus {
  provider: 'openai' | 'google_ai_studio'
  providerName: string
  configured: boolean
  verified: boolean
  model: string
  privacyNoticeSeen: boolean
}

export interface ReceiptImageSelection {
  cancelled: boolean
  batchId?: string
  images: { id: string; name: string }[]
}

export interface MeowJotImportResult {
  cancelled: boolean
  fileName?: string
  sourceRows: number
  imported: number
  duplicates: number
  skippedZeroAmount: number
}

export type ReceiptProcessResult =
  | { status: 'added' | 'duplicate'; transaction: Transaction; warnings: string[] }
  | { status: 'failed'; message: string; requestId?: string; warnings: string[] }
  | { status: 'cancelled'; warnings: string[] }

export interface BridgeError {
  code: string
  message: string
  data?: unknown
}

export interface BridgeRequest {
  id: string
  operation: BridgeOperation
  payload: Record<string, unknown>
}

export type BridgeResponse =
  | { id: string; ok: true; data: unknown }
  | { id: string; ok: false; error: BridgeError }

export interface BridgeOperations {
  'app.capabilities': { payload: Record<string, never>; result: AppCapabilities }
  'app.getStatus': { payload: Record<string, never>; result: AppStatus }
  'google.signIn': { payload: Record<string, never>; result: AppStatus }
  'google.disconnect': { payload: Record<string, never>; result: AppStatus }
  'sheet.bootstrap': { payload: Record<string, never>; result: AppStatus }
  'sheet.restore': { payload: Record<string, never>; result: AppStatus }
  'sheet.createReplacement': { payload: Record<string, never>; result: AppStatus }
  'sheet.resetTransactions': { payload: Record<string, never>; result: AppStatus }
  'testData.clear': { payload: Record<string, never>; result: { cleared: boolean } }
  'schema.getInfo': { payload: Record<string, never>; result: { version: number | null; latest: number; title?: string; locked: boolean; lockedAt?: string; lockToken?: string; unsupportedMessage?: string } }
  'schema.acquireLock': { payload: Record<string, never>; result: { acquired: boolean; lockToken?: string; lockedAt?: string } }
  'schema.releaseLock': { payload: { lockToken: string }; result: { released: boolean } }
  'schema.setVersion': { payload: { version: number }; result: { version: number } }
  'sheet.backupCopy': { payload: { from: number; to: number }; result: { url: string } }
  'sheet.readWorkbook': { payload: { sheetNames: string[] }; result: WorkbookSnapshot }
  'sheet.writeWorkbook': { payload: { workbook: WorkbookSnapshot; deleteSheets?: string[] }; result: { written: string[] } }
  'sheet.listTabs': { payload: { force?: boolean }; result: string[] }
  'data.initialTables': { payload: { force?: boolean }; result: { accounts: Account[]; holdings: Holding[]; prices: Price[]; categories: Category[]; tags: Tag[] } }
  'ai.getStatus': { payload: Record<string, never>; result: AiStatus }
  'ai.openSettings': { payload: Record<string, never>; result: AiStatus }
  'receipts.acceptPrivacy': { payload: Record<string, never>; result: { accepted: boolean } }
  'receipts.pick': { payload: { source: 'camera' | 'gallery' }; result: ReceiptImageSelection }
  'receipts.process': { payload: { batchId: string; imageId: string; accountId: string; holdingId: string }; result: ReceiptProcessResult }
  'receipts.cancel': { payload: { batchId: string }; result: { cancelled: boolean } }
  'receipts.discard': { payload: { batchId: string }; result: { discarded: boolean } }
  'receipts.takeInterrupted': { payload: Record<string, never>; result: { completed: number } }
  'imports.meowjot': { payload: { accountId: string; holdingId: string; priceCurrency: string }; result: MeowJotImportResult }
  'transactions.list': { payload: { utcMonths: string[]; force?: boolean }; result: { transactions: Transaction[]; skippedRows: number } }
  'transactions.create': { payload: { transaction: TransactionInput }; result: Transaction }
  'transactions.update': {
    payload: { id: string; sourceUtcMonth: string; transaction: TransactionInput }
    result: Transaction
  }
  'transactions.delete': { payload: { id: string; utcMonth: string }; result: { id: string } }
  'transactions.createGroup': { payload: { legs: Record<string, unknown>[] }; result: { legs: Record<string, unknown>[] } }
  'transactions.updateGroup': { payload: { groupId: string; legs: Record<string, unknown>[] }; result: { legs: Record<string, unknown>[] } }
  'transactions.deleteGroup': { payload: { groupId: string }; result: { groupId: string } }
  'accounts.list': { payload: Record<string, never>; result: Account[] }
  'accounts.create': { payload: { account: Omit<Account, 'accountId'> & { accountId?: string } }; result: Account }
  'accounts.update': { payload: { accountId: string; account: Partial<Account> }; result: Account }
  'accounts.reorder': { payload: { accountIds: string[] }; result: { reordered: boolean } }
  'accounts.delete': { payload: { accountId: string }; result: { accountId: string } }
  'holdings.list': { payload: Record<string, never>; result: Holding[] }
  'holdings.create': { payload: { holding: Omit<Holding, 'holdingId'> & { holdingId?: string } }; result: Holding }
  'holdings.update': { payload: { holdingId: string; holding: Partial<Holding> }; result: Holding }
  'holdings.delete': { payload: { holdingId: string }; result: { holdingId: string } }
  'prices.list': { payload: { holdingIds?: string[] }; result: Price[] }
  'prices.append': { payload: { prices: Price[] }; result: { appended: number } }
  'categories.list': { payload: Record<string, never>; result: Category[] }
  'categories.create': { payload: { category: CategoryInput }; result: Category }
  'categories.update': { payload: { id: string; category: CategoryInput }; result: Category }
  'categories.delete': { payload: { id: string }; result: { id: string } }
  'tags.list': { payload: Record<string, never>; result: Tag[] }
  'tags.create': { payload: { tag: TagInput }; result: Tag }
  'tags.update': { payload: { id: string; tag: TagInput }; result: Tag }
  'tags.delete': { payload: { id: string }; result: { id: string } }
}

export type BridgeOperation = keyof BridgeOperations

export interface BridgeClient {
  request<Operation extends BridgeOperation>(
    operation: Operation,
    payload: BridgeOperations[Operation]['payload'],
  ): Promise<BridgeOperations[Operation]['result']>
}

declare global {
  interface Window {
    FlutterBridge?: { postMessage(message: string): void }
    NgernPaiNaiBridge?: { receive(message: string): void }
  }
}

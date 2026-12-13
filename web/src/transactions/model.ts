import { parseTags } from '../tags/tagList'

export type TransactionType = 'income' | 'expense' | 'transfer'
export type TransactionSource = 'manual' | 'receipt_ai'

export interface TransactionInput {
  date: string
  time: string
  type: TransactionType
  category: string | null
  tag: string | null
  amount: number
  note: string
  destination: string | null
  transactionNumber: string | null
  source: TransactionSource
  dateInferred: boolean
  groupId?: string
  direction?: 'ADD' | 'REMOVE'
  accountId?: string | null
  holdingId?: string
  qty?: number
  unitPrice?: number
  priceCurrency?: string
  evidenceUrl?: string | null
  costLabel?: string | null
  merchant?: string | null
  taxWithheldAmount?: number
}

export interface Transaction extends TransactionInput {
  id: string
  createdAt: string
  updatedAt: string
}

export interface TransactionDraft {
  localDate: string
  localTime: string
  type: TransactionType
  category: string
  tag: string | null
  amount: number
  note: string
  destination: string | null
  transactionNumber: string | null
  source: TransactionSource
  dateInferred: boolean
}

/** UI helper for the comma-separated transaction wire field. */
export const transactionTags = (transaction: Pick<TransactionInput, 'tag'>): string[] => parseTags(transaction.tag)

/** Converts an unknown native-bridge value into a validated transaction. */
export default function mapTransaction(value: unknown): Transaction {
  if (!value || typeof value !== 'object') throw new Error('Transaction data is missing.')
  const row = value as Record<string, unknown>
  const type = row.type === 'income' || row.type === 'expense' || row.type === 'transfer' ? row.type : null
  const amount = Number(row.amount)
  if (!type || !Number.isFinite(amount) || amount <= 0) throw new Error('Transaction data is invalid.')
  return {
    id: String(row.id ?? ''),
    date: String(row.date ?? ''),
    time: String(row.time ?? ''),
    type,
    category: typeof row.category === 'string' && row.category ? row.category : type === 'transfer' ? 'Transfer' : null,
    tag: typeof row.tag === 'string' && row.tag ? row.tag : null,
    amount,
    note: String(row.note ?? ''),
    destination: typeof row.destination === 'string' && row.destination ? row.destination : null,
    transactionNumber: typeof row.transactionNumber === 'string' && row.transactionNumber ? row.transactionNumber : null,
    source: row.source === 'receipt_ai' ? 'receipt_ai' : 'manual',
    dateInferred: row.dateInferred === true,
    groupId: typeof row.groupId === 'string' ? row.groupId : undefined,
    direction: row.direction === 'ADD' || row.direction === 'REMOVE' ? row.direction : undefined,
    accountId: typeof row.accountId === 'string' && row.accountId ? row.accountId : null,
    holdingId: typeof row.holdingId === 'string' ? row.holdingId : undefined,
    qty: Number.isFinite(Number(row.qty)) ? Number(row.qty) : undefined,
    unitPrice: Number.isFinite(Number(row.unitPrice)) ? Number(row.unitPrice) : undefined,
    priceCurrency: typeof row.priceCurrency === 'string' ? row.priceCurrency : undefined,
    evidenceUrl: typeof row.evidenceUrl === 'string' && row.evidenceUrl ? row.evidenceUrl : null,
    costLabel: typeof row.costLabel === 'string' && row.costLabel ? row.costLabel : null,
    merchant: typeof row.merchant === 'string' && row.merchant ? row.merchant : null,
    createdAt: String(row.createdAt ?? ''),
    updatedAt: String(row.updatedAt ?? ''),
  }
}

export type AccountDisposition = 'archive' | 'delete' | 'restore'

export function accountDisposition(transactionCount: number, archived = false): AccountDisposition {
  if (archived) return 'restore'
  return transactionCount > 0 ? 'archive' : 'delete'
}

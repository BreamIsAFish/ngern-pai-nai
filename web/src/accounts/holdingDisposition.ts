export type HoldingDisposition = 'archive' | 'delete'

export function holdingDisposition(transactionCount: number): HoldingDisposition {
  return transactionCount > 0 ? 'archive' : 'delete'
}

import type { Account } from '../bridge/types'

export default function reorderAccountIds(accounts: Account[], accountId: string, delta: -1 | 1): string[] {
  const ordered = [...accounts].sort((a, b) => a.order - b.order)
  const active = ordered.filter(account => !account.archived)
  const index = active.findIndex(account => account.accountId === accountId)
  const target = index + delta
  if (index < 0 || target < 0 || target >= active.length) return ordered.map(account => account.accountId)
  const sourcePosition = ordered.findIndex(account => account.accountId === accountId)
  const targetPosition = ordered.findIndex(account => account.accountId === active[target].accountId)
  ;[ordered[sourcePosition], ordered[targetPosition]] = [ordered[targetPosition], ordered[sourcePosition]]
  return ordered.map(account => account.accountId)
}

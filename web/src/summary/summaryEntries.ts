import type { Holding } from '../bridge/types'
import { classify, describeGroup, type LedgerGroup, type Pricing } from '../ledger/engine'
import { parseTags } from '../tags/tagList'

export type SummaryKind = 'expense' | 'income' | 'transfer'

export interface SummaryEntry { key: string; kind: SummaryKind; group: LedgerGroup; category: string; amount: number; tags: string[]; title: string; moved?: boolean }

export interface SummaryTotals { entries: SummaryEntry[]; movedOut: number; movedIn: number; adjustments: number }

/** Spending, income and transfers of some groups, seen from the chosen accounts. Each cost line is its own entry. */
export function summaryEntries(groups: LedgerGroup[], boundary: Set<string>, pricing: Pricing, holdings: Holding[], accountName: (id: string) => string): SummaryTotals {
  const totals: SummaryTotals = { entries: [], movedOut: 0, movedIn: 0, adjustments: 0 }
  for (const group of groups) {
    const result = classify(group, boundary, pricing)
    const main = group.legs.find(leg => !leg.cost) ?? group.legs[0]
    const tags = parseTags(main.tag)
    const title = describeGroup(group, { holdings, accountName })
    result.costs.forEach((cost, index) => totals.entries.push({ key: `${group.groupId}:cost${index}`, kind: 'expense', group, category: cost.category, amount: cost.amount, tags, title: cost.label ? `${cost.label} · ${title}` : `${cost.category} · ${title}` }))
    if (result.kind === 'expense' || result.kind === 'income' || result.kind === 'transfer') {
      totals.entries.push({ key: group.groupId, kind: result.kind, group, category: result.kind === 'transfer' ? 'Transfer' : result.category, amount: result.amount, tags, title })
    } else if (result.kind === 'moved-out') {
      totals.movedOut += result.amount
      totals.entries.push({ key: group.groupId, kind: 'expense', group, category: result.category || 'Uncategorized', amount: result.amount, tags, title, moved: true })
    } else if (result.kind === 'moved-in') {
      totals.movedIn += result.amount
      totals.entries.push({ key: group.groupId, kind: 'income', group, category: result.category || 'Uncategorized', amount: result.amount, tags, title, moved: true })
    }
    else if (result.kind === 'adjustment') totals.adjustments += Math.abs(result.amount)
  }
  return totals
}

export const noTag = 'No tag'

/** Totals and counts per category or tag. An entry with several tags counts under each. */
export function breakdown(entries: SummaryEntry[], by: 'category' | 'tag') {
  const map = new Map<string, { amount: number; count: number }>()
  for (const entry of entries) {
    const keys = by === 'category' ? [entry.category] : entry.tags.length ? entry.tags : [noTag]
    for (const key of keys) {
      const current = map.get(key) ?? { amount: 0, count: 0 }
      map.set(key, { amount: current.amount + entry.amount / keys.length, count: current.count + 1 })
    }
  }
  return [...map.entries()].map(([name, value]) => ({ name, ...value })).sort((a, b) => b.amount - a.amount)
}

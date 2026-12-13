import { Fragment } from 'react'
import type { Account, Holding } from '../bridge/types'
import CategoryIcon from '../categories/CategoryIcon'
import Icon from '../ui/Icon'
import type { Category } from '../categories/model'
import { UNCATEGORIZED, classify, describeGroup, legThb, summarize, type LedgerGroup, type Pricing, type Scope } from '../ledger/engine'
import { dayLabel, money, quantity, thb } from '../ledger/format'
import { formatTags } from '../tags/tagList'

interface Props {
  groups: LedgerGroup[]
  scope: Scope
  accounts: Account[]
  holdings: Holding[]
  categories: Category[]
  pricing: Pricing
  boundary: Set<string>
  onOpen(group: LedgerGroup): void
}

interface Row { group: LedgerGroup; title: string; subtitle: string; amount: number; sign: '+' | '−' | ''; tone: 'spend' | 'income' | 'muted'; badge?: string; original?: string; iconUrl: string | null; uncategorized: boolean; mark: string }

/** Every transaction of the viewed month that touches the selected account(s), newest first. */
export default function ActivityList({ groups, scope, accounts, holdings, categories, pricing, boundary, onOpen }: Props) {
  const accountName = (id: string) => accounts.find(account => account.accountId === id)?.name ?? id
  const holdingOf = (id: string) => holdings.find(holding => holding.holdingId === id)
  const scopeAccount = scope === 'all' ? undefined : accounts.find(account => account.accountId === scope)
  const inBoundary = scope === 'all' || Boolean(scopeAccount?.inDefaultBoundary)
  const summary = summarize(groups, boundary, pricing)
  const total = (bucket: Record<string, number>) => Object.values(bucket).reduce((sum, value) => sum + value, 0)

  const rows: Row[] = groups.map(group => {
    const result = classify(group, boundary, pricing)
    const main = group.legs.filter(leg => !leg.cost)
    const costTotal = group.legs.filter(leg => leg.cost).reduce((sum, leg) => sum + legThb(leg, pricing), 0)
    const scoped = scope === 'all' ? main : main.filter(leg => leg.accountId === scope)
    const first = scoped[0] ?? main[0] ?? group.legs[0]
    const accountsTouched = [...new Set(group.legs.map(leg => accountName(leg.accountId)))].join(' → ')
    const tags = formatTags(first.tag)
    const title = describeGroup(group, { holdings, accountName })
    const uncategorized = (result.kind === 'expense' || result.kind === 'income') && result.category === UNCATEGORIZED && title !== UNCATEGORIZED
    const subtitle = [uncategorized ? UNCATEGORIZED : '', first.note && !title.toLowerCase().startsWith(first.note.toLowerCase()) ? first.note : '', accountsTouched, tags, costTotal ? `+ ${thb(costTotal)} costs` : ''].filter(Boolean).join(' · ')
    const holding = holdingOf(first.holdingId)
    const original = holding && !(holding.unit === '' && holding.priceCurrency.toUpperCase() === 'THB')
      ? holding.unit === '' ? money(first.qty, holding.priceCurrency) : `${quantity(first.qty)} ${holding.name}`
      : undefined
    const category = categories.find(item => item.name === result.category)
    const base = { group, title, subtitle, original, iconUrl: category?.iconUrl ?? null, uncategorized: result.category === UNCATEGORIZED }
    switch (result.kind) {
      case 'expense': return { ...base, amount: result.amount + result.costs.reduce((sum, cost) => sum + cost.amount, 0), sign: '−', tone: 'spend', mark: '−' }
      case 'income': return { ...base, amount: result.amount, sign: '+', tone: 'income', mark: '+' }
      case 'transfer': return { ...base, amount: result.amount, sign: '', tone: 'muted', badge: 'Not counted', mark: '↔' }
      case 'moved-out': return { ...base, amount: result.amount, sign: '−', tone: 'muted', badge: 'Moved out', mark: '↗' }
      case 'moved-in': return { ...base, amount: result.amount, sign: '+', tone: 'muted', badge: 'Moved in', mark: '↙' }
      case 'adjustment': return { ...base, amount: Math.abs(result.amount), sign: result.amount < 0 ? '−' : '+', tone: 'muted', badge: 'Adjustment', mark: '±' }
      case 'trade': return { ...base, amount: result.amount, sign: '', tone: 'muted', badge: 'Not counted', mark: '⇄' }
      default: {
        const net = main.reduce((sum, leg) => sum + (leg.direction === 'ADD' ? 1 : -1) * legThb(leg, pricing), 0)
        const sameAccount = new Set(main.map(leg => leg.accountId)).size === 1
        const both = main.some(leg => leg.direction === 'ADD') && main.some(leg => leg.direction === 'REMOVE')
        const amount = both ? main.filter(leg => leg.direction === 'REMOVE').reduce((sum, leg) => sum + legThb(leg, pricing), 0) : Math.abs(net)
        return { ...base, amount, sign: both ? '' : net < 0 ? '−' : '+', tone: 'muted', badge: sameAccount ? 'Not counted' : 'Moved', mark: both ? '⇄' : net < 0 ? '−' : '+' }
      }
    }
  })

  return <>
    <div className="ledger-totals" aria-label="Month totals">
      {inBoundary
        ? <><span>Spent<b>{thb(total(summary.expense))}</b></span><span>Income<b className="positive">{thb(total(summary.income))}</b></span></>
        : <><span>Moved in<b>{thb(summary.movedOut)}</b></span><span>Moved out<b>{thb(summary.movedIn)}</b></span></>}
    </div>
    {!rows.length && <p className="empty-note">No transactions this month.</p>}
    <div className="activity">
      {rows.map((row, index) => <Fragment key={row.group.groupId}>
        {(index === 0 || rows[index - 1].group.date !== row.group.date) && <h3 className="day-header">{dayLabel(row.group.date)}</h3>}
        <button aria-label={`${row.title}, ${row.sign}${thb(row.amount)}${row.badge ? `, ${row.badge}` : ''}`} className={`activity-row tone-${row.tone}`} data-group={row.group.groupId} onClick={() => onOpen(row.group)} type="button">
          <span className="row-mark">{row.iconUrl ? <CategoryIcon iconUrl={row.iconUrl} /> : row.uncategorized ? <Icon name="note" /> : row.mark}</span>
          <span className="row-copy"><strong>{row.title}</strong>{row.subtitle && <small>{row.subtitle}</small>}</span>
          <span className="row-amount"><b>{row.sign}{thb(row.amount)}</b><small>{row.badge ?? row.original ?? ''}{row.badge && row.original ? ` · ${row.original}` : ''}</small></span>
        </button>
      </Fragment>)}
    </div>
  </>
}

import type { Migration, Workbook } from './types'

const legHeaders = ['group_id', 'direction', 'account_id', 'holding_id', 'qty', 'unit_price', 'price_currency', 'evidence_url']
const newAccounts = [
  ['kbank', 'KBank', 'THB', 'TRUE', '1', 'FALSE'],
  ['truemoney', 'TrueMoney', 'THB', 'TRUE', '2', 'FALSE'],
  ['paotang', 'Pao Tang', 'THB', 'TRUE', '3', 'FALSE'],
  ['cash', 'Cash', 'THB', 'TRUE', '4', 'FALSE'],
]
const accountsHeader = ['account_id', 'name', 'base_currency', 'in_default_boundary', 'order', 'archived']
const holdingsHeader = ['holding_id', 'account_id', 'symbol', 'name', 'unit', 'price_currency', 'asset_class', 'archived', 'track_profit']
const holdings = [
  ['kbank-cash-thb', 'kbank', 'THB', 'Cash', '', 'THB', 'cash', 'FALSE', 'FALSE'],
  ['truemoney-cash-thb', 'truemoney', 'THB', 'Cash', '', 'THB', 'cash', 'FALSE', 'FALSE'],
  ['paotang-cash-thb', 'paotang', 'THB', 'Cash', '', 'THB', 'cash', 'FALSE', 'FALSE'],
  ['cash-cash-thb', 'cash', 'THB', 'Cash', '', 'THB', 'cash', 'FALSE', 'FALSE'],
  ['fx-usdthb', '', 'USDTHB', 'USD/THB', '', 'THB', 'fx', 'FALSE', 'FALSE'],
]
const pricesHeader = ['date', 'holding_id', 'price', 'price_currency', 'source']
const byText = (row: string[], header: string[], key: string) => row[header.indexOf(key)] ?? ''
const uuid = (seed: string) => {
  let hash = 2166136261
  for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  const hex = Array.from({ length: 4 }, (_, i) => (Math.imul(hash ^ (i * 0x45d9f3b), 0x45d9f3b) >>> 0).toString(16).padStart(8, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
const rowType = (row: string[], header: string[]) => byText(row, header, 'type').toLowerCase()

export const accountsV1: Migration = {
  from: 3,
  to: 4,
  up(wb) {
    const sheets = Object.fromEntries(Object.entries(wb.sheets).map(([key, rows]) => [key, rows.map(row => [...row])]))
    sheets.Accounts ??= [accountsHeader, ...newAccounts]
    sheets.Holdings ??= [holdingsHeader, ...holdings]
    sheets.Prices ??= [pricesHeader]
    const messages: string[] = []
    for (const [name, rows] of Object.entries(sheets)) {
      if (!name.startsWith('Transactions_') || rows.length === 0) continue
      const header = rows[0]
      if (header.includes('group_id')) continue
      rows[0] = [...header, ...legHeaders]
      const appended: string[][] = []
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i]
        if (!row?.some(Boolean)) continue
        const id = byText(row, header, 'id')
        const type = rowType(row, header)
        const amount = byText(row, header, 'amount')
        const note = byText(row, header, 'note').toLowerCase()
        const destination = byText(row, header, 'destination').toLowerCase()
        const category = byText(row, header, 'category').toLowerCase()
        const date = byText(row, header, 'date')
        const time = byText(row, header, 'time')
        const base = [id, type === 'income' ? 'ADD' : 'REMOVE', 'kbank', 'kbank-cash-thb', amount, '1', 'THB', '']
        if (type === 'income' || type === 'expense') {
          rows[i] = [...row.slice(0, header.length), id, type === 'income' ? 'ADD' : 'REMOVE', 'kbank', 'kbank-cash-thb', amount, '1', 'THB', '']
          if (category.includes('savings & investments') && note.includes('gold')) messages.push(`${name} row ${i + 1}: review gold purchase ${id}`)
          continue
        }
        if (type === 'transfer' && (note.includes('atm withdrawal') || destination === 'cash')) {
          rows[i] = [...row.slice(0, header.length), ...base]
          appended.push([uuid(`${id}-cash-transfer`), date, time, 'transfer', 'Transfer', '', amount, byText(row, header, 'note'), byText(row, header, 'destination'), '', 'migration_v4', byText(row, header, 'date_inferred'), byText(row, header, 'created_at'), byText(row, header, 'updated_at'), id, 'ADD', 'cash', 'cash-cash-thb', amount, '1', 'THB', ''])
          continue
        }
        if (type === 'transfer' && /(truemoney|ทรูมันนี่)/i.test(`${note} ${destination}`)) {
          rows[i] = [...row.slice(0, header.length), ...base]
          appended.push([uuid(`${id}-truemoney-transfer`), date, time, 'transfer', 'Transfer', '', amount, byText(row, header, 'note'), byText(row, header, 'destination'), '', 'migration_v4', byText(row, header, 'date_inferred'), byText(row, header, 'created_at'), byText(row, header, 'updated_at'), id, 'ADD', 'truemoney', 'truemoney-cash-thb', amount, '1', 'THB', ''])
          continue
        }
        if (type === 'transfer' && /(pao\s*tang|เป๋าตัง|g-wallet)/i.test(`${note} ${destination}`)) {
          rows[i] = [...row.slice(0, header.length), ...base]
          appended.push([uuid(`${id}-paotang-transfer`), date, time, 'transfer', 'Transfer', '', amount, byText(row, header, 'note'), byText(row, header, 'destination'), '', 'migration_v4', byText(row, header, 'date_inferred'), byText(row, header, 'created_at'), byText(row, header, 'updated_at'), id, 'ADD', 'paotang', 'paotang-cash-thb', amount, '1', 'THB', ''])
          continue
        }
        rows[i] = [...row.slice(0, header.length), ...base]
        if (type === 'transfer') messages.push(`${name} row ${i + 1}: review unmatched transfer ${id}`)
        if (category.includes('savings & investments') && note.includes('gold')) messages.push(`${name} row ${i + 1}: review gold purchase ${id}`)
      }
      rows.push(...appended)
    }
    return { sheets, migrationReport: { messages } }
  },
  down(wb) {
    const sheets = Object.fromEntries(Object.entries(wb.sheets).map(([key, rows]) => [key, rows.map(row => [...row])]))
    for (const [name, rows] of Object.entries(sheets)) {
      if (!name.startsWith('Transactions_') || !rows.length) continue
      const header = rows[0]
      const sourceIndex = header.indexOf('source')
      const idIndex = header.indexOf('id')
      const groupIndex = header.indexOf('group_id')
      const filtered = rows.slice(1).filter(row => !(row[sourceIndex] === 'migration_v4' && row[idIndex] !== row[groupIndex]))
      sheets[name] = [header.slice(0, 14), ...filtered.map(row => row.slice(0, 14))]
    }
    delete sheets.Accounts; delete sheets.Holdings; delete sheets.Prices
    return { sheets }
  },
}

export type AccountsV1Workbook = ReturnType<typeof accountsV1.up>
export const isWorkbook = (value: Workbook): value is Workbook => Boolean(value && value.sheets)

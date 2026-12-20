import type { Migration, Workbook } from '../types'

const legHeaders = ['group_id', 'direction', 'account_id', 'holding_id', 'qty', 'unit_price', 'price_currency', 'evidence_url']
const accountsHeader = ['account_id', 'name', 'base_currency', 'in_default_boundary', 'order', 'archived']
const holdingsHeader = ['holding_id', 'account_id', 'symbol', 'name', 'unit', 'price_currency', 'asset_class', 'archived', 'track_profit']
const legacyAccount = ['kbank', 'KBank', 'THB', 'TRUE', '1', 'FALSE']
const legacyHolding = ['kbank-cash-thb', 'kbank', 'THB', 'Cash', '', 'THB', 'cash', 'FALSE', 'FALSE']
const pricesHeader = ['date', 'holding_id', 'price', 'price_currency', 'source']
const byText = (row: string[], header: string[], key: string) => row[header.indexOf(key)] ?? ''
const uuid = (seed: string) => {
  let hash = 2166136261
  for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  const hex = Array.from({ length: 4 }, (_, i) => (Math.imul(hash ^ (i * 0x45d9f3b), 0x45d9f3b) >>> 0).toString(16).padStart(8, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
const rowType = (row: string[], header: string[]) => byText(row, header, 'type').toLowerCase()

const addAccounts = (wb: Workbook) => {
    const sheets = Object.fromEntries(Object.entries(wb.sheets).map(([key, rows]) => [key, rows.map(row => [...row])]))
    const hasLegacyTransactions = Object.entries(sheets).some(([name, rows]) => name.startsWith('Transactions_') && rows.slice(1).some(row => row.some(Boolean)))
    sheets.Accounts ??= [accountsHeader, ...(hasLegacyTransactions ? [legacyAccount] : [])]
    sheets.Holdings ??= [holdingsHeader, ...(hasLegacyTransactions ? [legacyHolding] : [])]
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
          appended.push([uuid(`${id}-cash-transfer`), date, time, 'transfer', 'Transfer', '', amount, byText(row, header, 'note'), byText(row, header, 'destination'), '', 'migration_v4', byText(row, header, 'date_inferred'), byText(row, header, 'created_at'), byText(row, header, 'updated_at'), id, 'ADD', 'kbank', 'kbank-cash-thb', amount, '1', 'THB', ''])
          continue
        }
        if (type === 'transfer' && /(truemoney|ทรูมันนี่)/i.test(`${note} ${destination}`)) {
          rows[i] = [...row.slice(0, header.length), ...base]
          appended.push([uuid(`${id}-truemoney-transfer`), date, time, 'transfer', 'Transfer', '', amount, byText(row, header, 'note'), byText(row, header, 'destination'), '', 'migration_v4', byText(row, header, 'date_inferred'), byText(row, header, 'created_at'), byText(row, header, 'updated_at'), id, 'ADD', 'kbank', 'kbank-cash-thb', amount, '1', 'THB', ''])
          continue
        }
        if (type === 'transfer' && /(pao\s*tang|เป๋าตัง|g-wallet)/i.test(`${note} ${destination}`)) {
          rows[i] = [...row.slice(0, header.length), ...base]
          appended.push([uuid(`${id}-paotang-transfer`), date, time, 'transfer', 'Transfer', '', amount, byText(row, header, 'note'), byText(row, header, 'destination'), '', 'migration_v4', byText(row, header, 'date_inferred'), byText(row, header, 'created_at'), byText(row, header, 'updated_at'), id, 'ADD', 'kbank', 'kbank-cash-thb', amount, '1', 'THB', ''])
          continue
        }
        rows[i] = [...row.slice(0, header.length), ...base]
        if (type === 'transfer') messages.push(`${name} row ${i + 1}: review unmatched transfer ${id}`)
        if (category.includes('savings & investments') && note.includes('gold')) messages.push(`${name} row ${i + 1}: review gold purchase ${id}`)
      }
      rows.push(...appended)
    }
    return { sheets, migrationReport: { messages } }
}

const v5TransactionHeaders = ['id', 'group_id', 'date', 'time', 'direction', 'account_id', 'holding_id', 'qty', 'unit_price', 'price_currency', 'category', 'tag', 'note', 'cost_label', 'merchant', 'transaction_number', 'evidence_url', 'source', 'date_inferred', 'created_at', 'updated_at']
const transactionHeaders = [...v5TransactionHeaders.slice(0, 13), ...v5TransactionHeaders.slice(14)]
const field = (row: string[], header: string[], key: string) => row[header.indexOf(key)] ?? ''

const cleanColumns = (workbook: Workbook): Workbook => {
  const sheets = Object.fromEntries(Object.entries(workbook.sheets).map(([name, rows]) => [name, rows.map(row => [...row])]))
  for (const [name, rows] of Object.entries(sheets)) {
    if (!name.startsWith('Transactions_')) continue
    if (!rows.length) { rows.push(v5TransactionHeaders); continue }
    const header = rows[0]
    rows[0] = v5TransactionHeaders
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i]
      const type = field(row, header, 'type')
      const legacy = !field(row, header, 'direction') || !field(row, header, 'account_id') || !field(row, header, 'holding_id') || !field(row, header, 'qty') || !field(row, header, 'unit_price')
      rows[i] = [
        field(row, header, 'id'), field(row, header, 'group_id') || field(row, header, 'id'),
        field(row, header, 'date'), field(row, header, 'time'),
        legacy ? type === 'income' ? 'ADD' : 'REMOVE' : field(row, header, 'direction'),
        legacy ? 'kbank' : field(row, header, 'account_id'),
        legacy ? 'kbank-cash-thb' : field(row, header, 'holding_id'),
        legacy ? field(row, header, 'amount') : field(row, header, 'qty'),
        legacy ? '1' : field(row, header, 'unit_price'),
        legacy ? 'THB' : field(row, header, 'price_currency'),
        type === 'transfer' ? 'Transfer' : field(row, header, 'category'),
        field(row, header, 'tag'), field(row, header, 'note'),
        field(row, header, 'destination').startsWith('cost:') ? field(row, header, 'destination').slice(5) || 'Fee' : '',
        field(row, header, 'destination').startsWith('cost:') ? '' : field(row, header, 'destination'),
        field(row, header, 'transaction_number'), field(row, header, 'evidence_url'), field(row, header, 'source'),
        field(row, header, 'date_inferred'), field(row, header, 'created_at'), field(row, header, 'updated_at'),
      ]
    }
  }
  const holdings = sheets.Holdings
  if (holdings?.length) {
    const header = holdings[0]
    sheets.Holdings = [
      ['holding_id', 'account_id', 'name', 'unit', 'price_currency', 'archived', 'track_profit'],
      ...holdings.slice(1).map(row => [
        field(row, header, 'holding_id'), field(row, header, 'account_id'),
        field(row, header, 'name') || field(row, header, 'symbol'), field(row, header, 'unit'),
        field(row, header, 'price_currency'), field(row, header, 'archived'), field(row, header, 'track_profit'),
      ]),
    ]
  }
  return { sheets }
}

const dropCostLabel = (workbook: Workbook): Workbook => {
  const sheets = Object.fromEntries(Object.entries(workbook.sheets).map(([name, rows]) => [name, rows.map(row => [...row])]))
  for (const [name, rows] of Object.entries(sheets)) {
    if (!name.startsWith('Transactions_') || !rows.length) continue
    const costLabelIndex = rows[0].indexOf('cost_label')
    if (costLabelIndex < 0) continue
    rows[0] = transactionHeaders
    for (let i = 1; i < rows.length; i++) rows[i].splice(costLabelIndex, 1)
  }
  return { sheets }
}

export const v2: Migration = {
  from: 1,
  to: 2,
  up(workbook) {
    const accounts = addAccounts(workbook)
    return { ...dropCostLabel(cleanColumns({ sheets: accounts.sheets })), migrationReport: accounts.migrationReport }
  },
  down(workbook) {
    const sheets = Object.fromEntries(Object.entries(workbook.sheets).map(([name, rows]) => [name, rows.map(row => [...row])]))
    for (const [name, rows] of Object.entries(sheets)) {
      if (!name.startsWith('Transactions_') || !rows.length) continue
      const header = rows[0]
      const sourceIndex = header.indexOf('source')
      const idIndex = header.indexOf('id')
      const groupIndex = header.indexOf('group_id')
      const originalHeader = ['id','date','time','type','category','tag','amount','note','destination','transaction_number','source','date_inferred','created_at','updated_at']
      sheets[name] = [originalHeader, ...rows.slice(1).filter(row => !(row[sourceIndex] === 'migration_v4' && row[idIndex] !== row[groupIndex])).map(row => [
        field(row, header, 'id'), field(row, header, 'date'), field(row, header, 'time'),
        field(row, header, 'category') === 'Transfer' ? 'transfer' : field(row, header, 'direction') === 'ADD' ? 'income' : 'expense', field(row, header, 'category'),
        field(row, header, 'tag'), String((Number(field(row, header, 'qty')) || 0) * (Number(field(row, header, 'unit_price')) || 0)),
        field(row, header, 'note'), field(row, header, 'merchant'), field(row, header, 'transaction_number'),
        field(row, header, 'source'), field(row, header, 'date_inferred'), field(row, header, 'created_at'), field(row, header, 'updated_at'),
      ])]
    }
    delete sheets.Accounts; delete sheets.Holdings; delete sheets.Prices
    return { sheets }
  },
}

import type { Migration, Workbook } from './types'

const transactionHeaders = ['id', 'group_id', 'date', 'time', 'direction', 'account_id', 'holding_id', 'qty', 'unit_price', 'price_currency', 'category', 'tag', 'note', 'cost_label', 'merchant', 'transaction_number', 'evidence_url', 'source', 'date_inferred', 'created_at', 'updated_at']
const holdingHeaders = ['holding_id', 'account_id', 'name', 'unit', 'price_currency', 'archived', 'track_profit']
const legacyTransactionHeaders = ['id', 'date', 'time', 'type', 'category', 'tag', 'amount', 'note', 'destination', 'transaction_number', 'source', 'date_inferred', 'created_at', 'updated_at']
const legacyHoldingHeaders = ['holding_id', 'account_id', 'symbol', 'name', 'unit', 'price_currency', 'asset_class', 'archived', 'track_profit']
const rollbackKey = 'schema_v5_rollback_'
const field = (row: string[], header: string[], name: string) => row[header.indexOf(name)] ?? ''
const copy = (wb: Workbook) => Object.fromEntries(Object.entries(wb.sheets).map(([name, rows]) => [name, rows.map(row => [...row])]))

export const sheetsV5: Migration = {
  from: 4,
  to: 5,
  up(wb) {
    const sheets = copy(wb)
    if (sheets._Metadata) sheets._Metadata = sheets._Metadata.filter(row => !row[0]?.startsWith(rollbackKey))
    for (const [name, rows] of Object.entries(sheets)) {
      if (!name.startsWith('Transactions_') || !rows.length) continue
      const header = rows[0]
      rows[0] = transactionHeaders
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i]
        const oldType = field(row, header, 'type')
        const oldAmount = field(row, header, 'amount')
        const legacy = !field(row, header, 'direction') || !field(row, header, 'account_id') || !field(row, header, 'holding_id') || !field(row, header, 'qty') || !field(row, header, 'unit_price')
        const direction = legacy ? oldType === 'income' ? 'ADD' : 'REMOVE' : field(row, header, 'direction')
        const qty = legacy ? oldAmount : field(row, header, 'qty')
        const unitPrice = legacy ? '1' : field(row, header, 'unit_price')
        const destination = field(row, header, 'destination')
        const isCost = destination.startsWith('cost:')
        let category = field(row, header, 'category')
        if (oldType === 'transfer') category = 'Transfer'
        rows[i] = [
          field(row, header, 'id'), field(row, header, 'group_id') || field(row, header, 'id'),
          field(row, header, 'date'), field(row, header, 'time'), direction,
          legacy ? 'kbank' : field(row, header, 'account_id'),
          legacy ? 'kbank-cash-thb' : field(row, header, 'holding_id'), qty, unitPrice,
          legacy ? 'THB' : field(row, header, 'price_currency'), category,
          field(row, header, 'tag'), field(row, header, 'note'),
          isCost ? destination.slice(5) || 'Fee' : '', isCost ? '' : destination,
          field(row, header, 'transaction_number'), field(row, header, 'evidence_url'),
          field(row, header, 'source'), field(row, header, 'date_inferred'),
          field(row, header, 'created_at'), field(row, header, 'updated_at'),
        ]
      }
    }
    if (sheets.Holdings?.length) {
      const [header, ...rows] = sheets.Holdings
      sheets.Holdings = [holdingHeaders, ...rows.filter(row => field(row, header, 'asset_class') !== 'fx').map(row => [
        field(row, header, 'holding_id'), field(row, header, 'account_id'), field(row, header, 'name') || field(row, header, 'symbol'),
        field(row, header, 'unit'), field(row, header, 'price_currency'), field(row, header, 'archived'),
        field(row, header, 'track_profit'),
      ])]
    }
    return { sheets }
  },
  down(wb) {
    const sheets = copy(wb)
    if (sheets._Metadata) sheets._Metadata = sheets._Metadata.filter(row => !row[0]?.startsWith(rollbackKey))
    const accountHeader = sheets.Accounts?.[0] ?? []
    const accountCurrencies = new Map((sheets.Accounts?.slice(1) ?? []).map(row => [field(row, accountHeader, 'account_id'), field(row, accountHeader, 'base_currency')]))
    for (const [name, rows] of Object.entries(sheets)) {
      if (!name.startsWith('Transactions_') || !rows.length) continue
      const header = rows[0]
      const transactionRows = rows.slice(1)
      const groupCounts = new Map<string, number>()
      for (const row of transactionRows) {
        const groupId = field(row, header, 'group_id')
        groupCounts.set(groupId, (groupCounts.get(groupId) ?? 0) + 1)
      }
      sheets[name] = [legacyTransactionHeaders, ...transactionRows.map(row => {
        const direction = field(row, header, 'direction')
        const category = field(row, header, 'category')
        const legacyTransfer = category === 'Transfer' && groupCounts.get(field(row, header, 'group_id')) === 1
        const qty = Number(field(row, header, 'qty')) || 0
        const unitPrice = Number(field(row, header, 'unit_price')) || 0
        const costLabel = field(row, header, 'cost_label')
        const merchant = field(row, header, 'merchant')
        const destination = costLabel ? `cost:${costLabel}` : merchant
        return [
          field(row, header, 'id'), field(row, header, 'date'), field(row, header, 'time'),
          legacyTransfer ? 'transfer' : direction === 'ADD' ? 'income' : 'expense',
          category, field(row, header, 'tag'), String(qty * unitPrice), field(row, header, 'note'),
          destination, field(row, header, 'transaction_number'), field(row, header, 'source'),
          field(row, header, 'date_inferred'), field(row, header, 'created_at'), field(row, header, 'updated_at'),
        ]
      })]
    }
    {
      const sourceHoldings = sheets.Holdings ?? [holdingHeaders]
      const header = sourceHoldings[0]
      const holdings = sourceHoldings.slice(1).filter(row => field(row, header, 'holding_id') !== 'fx-usdthb').map(row => {
        const name = field(row, header, 'name')
        const unit = field(row, header, 'unit')
        const accountId = field(row, header, 'account_id')
        const currency = field(row, header, 'price_currency')
        return [field(row, header, 'holding_id'), accountId, name, name, unit, currency,
          !unit && currency && currency === accountCurrencies.get(accountId) ? 'cash' : '',
          field(row, header, 'archived'), field(row, header, 'track_profit')]
      })
      sheets.Holdings = [legacyHoldingHeaders, ...holdings, ['fx-usdthb', '', 'USD/THB', 'USD/THB', '', 'THB', 'fx', 'TRUE', 'FALSE']]
    }
    return { sheets }
  },
}

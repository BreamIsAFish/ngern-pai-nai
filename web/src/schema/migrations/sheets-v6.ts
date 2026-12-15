import type { Migration, Workbook } from './types'

const v6Headers = ['id', 'group_id', 'date', 'time', 'direction', 'account_id', 'holding_id', 'qty', 'unit_price', 'price_currency', 'category', 'tag', 'note', 'merchant', 'transaction_number', 'evidence_url', 'source', 'date_inferred', 'created_at', 'updated_at']
const v5Headers = [...v6Headers.slice(0, 13), 'cost_label', ...v6Headers.slice(13)]
const copy = (wb: Workbook) => Object.fromEntries(Object.entries(wb.sheets).map(([name, rows]) => [name, rows.map(row => [...row])]))

export const sheetsV6: Migration = {
  from: 5,
  to: 6,
  up(wb) {
    const sheets = copy(wb)
    for (const [name, rows] of Object.entries(sheets)) {
      if (!name.startsWith('Transactions_') || !rows.length) continue
      const header = rows[0]
      rows[0] = v6Headers
      const costIndex = header.indexOf('cost_label')
      if (costIndex >= 0) for (let i = 1; i < rows.length; i++) rows[i].splice(costIndex, 1)
    }
    return { sheets }
  },
  down(wb) {
    const sheets = copy(wb)
    for (const [name, rows] of Object.entries(sheets)) {
      if (!name.startsWith('Transactions_') || !rows.length) continue
      const header = rows[0]
      rows[0] = v5Headers
      const merchantIndex = header.indexOf('merchant')
      for (let i = 1; i < rows.length; i++) rows[i].splice(merchantIndex < 0 ? 13 : merchantIndex, 0, '')
    }
    return { sheets }
  },
}

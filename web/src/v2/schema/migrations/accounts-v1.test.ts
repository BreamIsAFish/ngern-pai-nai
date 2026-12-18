import { describe, expect, it } from 'vitest'
import { accountsV1 } from './accounts-v1'
import type { Workbook } from './types'

const header = ['id','date','time','type','category','tag','amount','note','destination','transaction_number','source','date_inferred','created_at','updated_at']
const workbook: Workbook = { sheets: { Transactions_2026_11: [header,
  ['e1','2026-11-01','01:00:00','expense','Food','','120','Lunch','','','manual','FALSE','c','u'],
  ['i1','2026-11-02','02:00:00','income','Salary','','50000','','','', 'manual','FALSE','c','u'],
  ['t1','2026-11-03','03:00:00','transfer','Transfer','','500','top up','TrueMoney','','manual','FALSE','c','u'],
  ['t2','2026-11-04','04:00:00','transfer','Transfer','','400','เป๋าตัง','','','manual','FALSE','c','u'],
  ['t3','2026-11-05','05:00:00','transfer','Transfer','','1000','ATM withdrawal','Cash','','manual','FALSE','c','u'],
  ['t4','2026-11-06','06:00:00','transfer','Transfer','','2500','other transfer','friend','','manual','FALSE','c','u'],
  ['g1','2026-11-07','07:00:00','transfer','Savings & Investments','','2505','ซื้อ gold','','','manual','FALSE','c','u'],
] } }

describe('accounts-v1 migration', () => {
  it('maps old rows to legs, creates wallet legs, and reports unresolved history', () => {
    const result = accountsV1.up(workbook)
    expect(result.sheets.Holdings[0]).toHaveLength(9)
    expect(result.sheets.Holdings[1][8]).toBe('FALSE')
    const rows = result.sheets.Transactions_2026_11
    const h = rows[0]
    const col = (row: string[], name: string) => row[h.indexOf(name)]
    expect(col(rows[1], 'direction')).toBe('REMOVE')
    expect(col(rows[2], 'direction')).toBe('ADD')
    expect(rows.find(row => row[0] !== 't1' && col(row, 'group_id') === 't1')?.[0]).toMatch(/^[0-9a-f-]{36}$/)
    expect(rows.find(row => row[0] !== 't2' && col(row, 'group_id') === 't2')?.[16]).toBe('kbank')
    expect(rows.find(row => row[0] !== 't3' && col(row, 'group_id') === 't3')?.[16]).toBe('kbank')
    expect(result.sheets.Accounts.slice(1)).toEqual([['kbank', 'KBank', 'THB', 'TRUE', '1', 'FALSE']])
    expect(result.sheets.Holdings.slice(1)).toEqual([['kbank-cash-thb', 'kbank', 'THB', 'Cash', '', 'THB', 'cash', 'FALSE', 'FALSE']])
    expect(result.migrationReport?.messages.join(' ')).toContain('unmatched transfer t4')
    expect(result.migrationReport?.messages.join(' ')).toContain('gold purchase g1')
  })

  it('adds the v4 track_profit column with profit tracking disabled for migrated cash and FX holdings', () => {
    const result = accountsV1.up(workbook)
    const [header, ...rows] = result.sheets.Holdings
    expect(header).toContain('track_profit')
    expect(rows.map(row => row[header.indexOf('track_profit')])).toEqual(['FALSE'])
  })

  it('does not create default accounts or holdings for an empty sheet', () => {
    const empty: Workbook = { sheets: { Transactions_2026_11: [header] } }
    const result = accountsV1.up(empty)
    expect(result.sheets.Accounts).toEqual([['account_id', 'name', 'base_currency', 'in_default_boundary', 'order', 'archived']])
    expect(result.sheets.Holdings).toEqual([['holding_id', 'account_id', 'symbol', 'name', 'unit', 'price_currency', 'asset_class', 'archived', 'track_profit']])
    expect(accountsV1.down(result)).toEqual(empty)
  })

  it('returns exactly to the v3 workbook when rolled back', () => {
    expect(accountsV1.down(accountsV1.up(workbook))).toEqual(workbook)
  })
})

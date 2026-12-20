import { describe, expect, it } from 'vitest'
import { v2 } from './migration'
import type { Workbook } from '../types'

const header = ['id','date','time','type','category','tag','amount','note','destination','transaction_number','source','date_inferred','created_at','updated_at']
const workbook: Workbook = { sheets: {
  _Metadata: [['key','value'],['schema_version','3'],['migration_lock','keep'],['initialized_at','then']],
  Transactions_2026_11: [header,
    ['expense','2026-11-01','01:00:00','expense','Food','','120','Lunch','','','manual','FALSE','c','u'],
    ['income','2026-11-02','02:00:00','income','Salary','','50000','','','', 'manual','FALSE','c','u'],
    ['atm','2026-11-03','03:00:00','transfer','Transfer','','500','ATM withdrawal','Cash','','manual','FALSE','c','u'],
    [],
    ['true','2026-11-04','04:00:00','transfer','Transfer','','100','top up','TrueMoney','','manual','FALSE','c','u'],
    ['pao','2026-11-05','05:00:00','transfer','Transfer','','250','เติมเงิน เป๋าตัง','','','manual','FALSE','c','u'],
    ['unmatched','2026-11-06','06:00:00','transfer','Transfer','','400','other transfer','friend','','manual','FALSE','c','u'],
    ['gold','2026-11-07','07:00:00','expense','Savings & Investments','','2505','buy gold','','','manual','FALSE','c','u'],
  ],
  Transactions_2026_12: [],
} }

describe('v2 format migration', () => {
  it('converts v1 rows, reports review cases, and creates expected account tabs', () => {
    const result = v2.up(workbook)
    const rows = result.sheets.Transactions_2026_11
    expect(rows[0]).toEqual(['id','group_id','date','time','direction','account_id','holding_id','qty','unit_price','price_currency','category','tag','note','merchant','transaction_number','evidence_url','source','date_inferred','created_at','updated_at'])
    expect(rows[1].slice(4, 10)).toEqual(['REMOVE','kbank','kbank-cash-thb','120','1','THB'])
    expect(rows[4].slice(4, 10)).toEqual(['REMOVE','kbank','kbank-cash-thb','','1','THB'])
    expect(rows.filter(row => row[1] === 'atm')).toHaveLength(2)
    expect(rows.filter(row => row[1] === 'true')).toHaveLength(2)
    expect(rows.filter(row => row[1] === 'pao')).toHaveLength(2)
    expect(result.migrationReport?.messages.join(' ')).toContain('unmatched transfer unmatched')
    expect(result.migrationReport?.messages.join(' ')).toContain('gold purchase gold')
    expect(result.sheets.Accounts.slice(1)).toEqual([['kbank','KBank','THB','TRUE','1','FALSE']])
    expect(result.sheets.Holdings[1]).toEqual(['kbank-cash-thb','kbank','Cash','','THB','FALSE','FALSE'])
    expect(result.sheets.Prices).toEqual([['date','holding_id','price','price_currency','source']])
    expect(result.sheets.Transactions_2026_12).toEqual([rows[0]])
  })

  it('matches the frozen v2 workbook fixture', () => {
    const source: Workbook = { sheets: { Transactions_2025_01: [header, ['only','2025-01-01','08:00:00','income','Salary','','10','','','','manual','FALSE','c','u']] } }
    const result = v2.up(source)
    expect(result.sheets).toEqual({
      Transactions_2025_01: [
        ['id','group_id','date','time','direction','account_id','holding_id','qty','unit_price','price_currency','category','tag','note','merchant','transaction_number','evidence_url','source','date_inferred','created_at','updated_at'],
        ['only','only','2025-01-01','08:00:00','ADD','kbank','kbank-cash-thb','10','1','THB','Salary','','','','','','manual','FALSE','c','u'],
      ],
      Accounts: [['account_id','name','base_currency','in_default_boundary','order','archived'], ['kbank','KBank','THB','TRUE','1','FALSE']],
      Holdings: [['holding_id','account_id','name','unit','price_currency','archived','track_profit'], ['kbank-cash-thb','kbank','Cash','','THB','FALSE','FALSE']],
      Prices: [['date','holding_id','price','price_currency','source']],
    })
  })

  it('round trips the original v1 tabs and removes migration-added transfer legs', () => {
    const source = { sheets: {
      ...workbook.sheets,
      Transactions_2026_11: [workbook.sheets.Transactions_2026_11[0], ...workbook.sheets.Transactions_2026_11.slice(1).filter(row => row.length > 0)],
      Transactions_2026_12: [header],
    } }
    const migrated = v2.up(source)
    const reverted = v2.down({ sheets: migrated.sheets })
    expect(reverted).toEqual(source)
    expect(Object.keys(reverted.sheets)).not.toContain('Accounts')
    expect(reverted.sheets.Transactions_2026_11.filter(row => row[10] === 'migration_v4')).toHaveLength(0)
  })
})

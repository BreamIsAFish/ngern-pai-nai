import { describe, expect, it } from 'vitest'
import { sheetsV5 } from './sheets-v5'
import type { Workbook } from './types'

const txHeader = ['id','date','time','type','category','tag','amount','note','destination','transaction_number','source','date_inferred','created_at','updated_at','group_id','direction','account_id','holding_id','qty','unit_price','price_currency','evidence_url']
const wb: Workbook = { sheets: {
  _Metadata: [['key','value'], ['schema_version','4'], ['initialized_at','now']],
  Accounts: [['account_id','name','base_currency','in_default_boundary','order','archived'], ['acct','Brokerage','USD','TRUE','1','FALSE']],
  Transactions_2026_12: [txHeader,
    ['trade','2026-12-01','09:00:00','expense','Investments','','200','buy','cost:','','manual','FALSE','c','u','g1','REMOVE','acct','stock','2','100','USD',''],
    ['fee','2026-12-01','09:00:00','expense','Fees','','5','fee','cost:','','manual','FALSE','c','u','g1','REMOVE','acct','cash','5','1','USD',''],
    ['shop','2026-12-02','10:00:00','expense','Food','','12','lunch','Cafe','T1','manual','FALSE','c','u','g2','REMOVE','acct','cash','12','1','THB',''],
    ['old-income','2026-12-03','11:00:00','income','Salary','','80','','','', 'manual','FALSE','c','u'],
    ['old-transfer','2026-12-04','12:00:00','transfer','Transfer','','90','move','','','manual','FALSE','c','u'],
  ],
  Holdings: [['holding_id','account_id','symbol','name','unit','price_currency','asset_class','archived','track_profit'],
    ['stock','acct','ABC','Alphabet','share','USD','us_stock','FALSE','TRUE'],
    ['cash-usd','acct','USD cash','USD cash','','USD','cash','FALSE','FALSE'],
    ['fx-usdthb','','USD/THB','USD/THB','','THB','fx','TRUE','FALSE']],
  Prices: [['date','holding_id','price','price_currency','source'], ['2026-12-01','fx-usdthb','35','THB','manual']],
} }

describe('sheets-v5 migration', () => {
  it('converts v4 rows and holdings, splits cost and merchant, and keeps FX prices independent of Holdings', () => {
    const result = sheetsV5.up(wb)
    const rows = result.sheets.Transactions_2026_12
    expect(rows[0]).toEqual(['id','group_id','date','time','direction','account_id','holding_id','qty','unit_price','price_currency','category','tag','note','cost_label','merchant','transaction_number','evidence_url','source','date_inferred','created_at','updated_at'])
    expect(rows[1][13]).toBe('Fee')
    expect(rows[1][14]).toBe('')
    expect(rows[3][14]).toBe('Cafe')
    expect(rows[4].slice(4, 10)).toEqual(['ADD','kbank','kbank-cash-thb','80','1','THB'])
    expect(rows[5][10]).toBe('Transfer')
    expect(result.sheets.Holdings[0]).toEqual(['holding_id','account_id','name','unit','price_currency','archived','track_profit'])
    expect(result.sheets.Holdings.slice(1)).toEqual([['stock','acct','Alphabet','share','USD','FALSE','TRUE'], ['cash-usd','acct','USD cash','','USD','FALSE','FALSE']])
    expect(result.sheets.Prices[1][1]).toBe('fx-usdthb')
  })

  it('reconstructs v4 values, preserves v5 rows, and stores no workbook rollback data', () => {
    const v5 = sheetsV5.up(wb)
    v5.sheets.Transactions_2026_12.push(['added-v5','added-v5','2026-12-05','13:00:00','REMOVE','acct','stock','3','4','USD','Food','','new','','Shop','','','manual','FALSE','c','u'])
    v5.sheets.Transactions_2026_12.push(
      ['move-out','multi','2026-12-06','14:00:00','REMOVE','acct','cash-usd','5','1','USD','Transfer','','move','','','', '', 'manual','FALSE','c','u'],
      ['move-in','multi','2026-12-06','14:00:00','ADD','acct','stock','5','1','USD','Transfer','','move','','','', '', 'manual','FALSE','c','u'],
    )
    const v4 = sheetsV5.down(v5)
    const rows = v4.sheets.Transactions_2026_12
    expect(rows[1].slice(0, 9)).toEqual(['trade','2026-12-01','09:00:00','expense','Investments','','200','buy','cost:Fee'])
    expect(rows[2].slice(0, 9)).toEqual(['fee','2026-12-01','09:00:00','expense','Fees','','5','fee','cost:Fee'])
    expect(rows[3].slice(0, 9)).toEqual(['shop','2026-12-02','10:00:00','expense','Food','','12','lunch','Cafe'])
    expect(rows[4].slice(0, 9)).toEqual(['old-income','2026-12-03','11:00:00','income','Salary','','80','',''])
    expect(rows[5].slice(0, 9)).toEqual(['old-transfer','2026-12-04','12:00:00','transfer','Transfer','','90','move',''])
    expect(rows[6].slice(0, 9)).toEqual(['added-v5','2026-12-05','13:00:00','expense','Food','','12','new','Shop'])
    expect(rows[7][3]).toBe('expense')
    expect(rows[8][3]).toBe('income')
    expect(v4.sheets.Holdings).toEqual([
      ['holding_id','account_id','symbol','name','unit','price_currency','asset_class','archived','track_profit'],
      ['stock','acct','Alphabet','Alphabet','share','USD','','FALSE','TRUE'],
      ['cash-usd','acct','USD cash','USD cash','','USD','cash','FALSE','FALSE'],
      ['fx-usdthb','','USD/THB','USD/THB','','THB','fx','TRUE','FALSE'],
    ])
    expect(v4.sheets._Metadata?.some(row => row[0].startsWith('schema_v5_rollback_'))).toBe(false)
  })
})

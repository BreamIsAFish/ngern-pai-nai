import { describe, expect, it } from 'vitest'
import { sheetsV6 } from './sheets-v6'
import type { Workbook } from './types'

const workbook: Workbook = { sheets: {
  _Metadata: [['key', 'value'], ['schema_version', '5']],
  Transactions_2026_12: [
    ['id','group_id','date','time','direction','account_id','holding_id','qty','unit_price','price_currency','category','tag','note','cost_label','merchant','transaction_number','evidence_url','source','date_inferred','created_at','updated_at'],
    ['old-fee','g1','2026-12-01','10:00:00','REMOVE','dime','dime-cash-usd','0.5','1','USD','Fees','','','Commission','','','','manual','FALSE','c','u'],
  ],
} }

describe('sheets-v6 migration', () => {
  it('drops the label column and preserves legacy fee removals as ordinary transaction rows', () => {
    const result = sheetsV6.up(workbook).sheets.Transactions_2026_12
    expect(result[0]).toEqual(['id','group_id','date','time','direction','account_id','holding_id','qty','unit_price','price_currency','category','tag','note','merchant','transaction_number','evidence_url','source','date_inferred','created_at','updated_at'])
    expect(result[1]).toEqual(['old-fee','g1','2026-12-01','10:00:00','REMOVE','dime','dime-cash-usd','0.5','1','USD','Fees','','','','','','manual','FALSE','c','u'])
  })

  it('rebuilds v5 with an empty cost_label column on rollback', () => {
    const v6 = sheetsV6.up(workbook)
    const rows = sheetsV6.down(v6).sheets.Transactions_2026_12
    expect(rows[0]).toContain('cost_label')
    expect(rows[1][13]).toBe('')
    expect(rows[1][14]).toBe('')
  })
})

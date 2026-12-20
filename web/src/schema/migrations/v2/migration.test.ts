import { describe, expect, it } from 'vitest'
import fixtureJson from '../../../../../app/test/fixtures/v2_migration_output.json?raw'
import { v2 } from './migration'
import type { Workbook } from '../types'

const header = ['id','date','time','type','category','tag','amount','note','destination','transaction_number','source','date_inferred','created_at','updated_at']
const source: Workbook = { sheets: {
  Transactions_2026_11: [header,
    ['income-1','2026-11-01','01:00:00','income','Salary','','50000','','','', 'manual','FALSE','2026-11-01T01:00:00.000Z','2026-11-01T01:00:00.000Z'],
    ['expense-1','2026-11-02','02:00:00','expense','Food','','120','Lunch','','','receipt_ai','FALSE','2026-11-02T02:00:00.000Z','2026-11-02T02:00:00.000Z'],
    ['transfer-1','2026-11-03','03:00:00','transfer','Transfer','','500','ATM withdrawal','Cash','','manual','FALSE','2026-11-03T03:00:00.000Z','2026-11-03T03:00:00.000Z'],
  ],
  Transactions_2026_12: [],
} }

describe('v2 format migration', () => {
  it('moves every transfer between two hidden Contra legs, without touching KBank', () => {
    const result = v2.up(source)
    const rows = result.sheets.Transactions_2026_11
    expect(rows[1].slice(4, 10)).toEqual(['ADD','kbank','kbank-cash-thb','50000','1','THB'])
    expect(rows[2].slice(4, 10)).toEqual(['REMOVE','kbank','kbank-cash-thb','120','1','THB'])
    const transferLegs = rows.filter(row => row[1] === 'transfer-1')
    expect(transferLegs).toHaveLength(2)
    expect(transferLegs.map(row => row.slice(4, 10))).toEqual([
      ['REMOVE','contra-v1-transfers','contra-v1-transfers-cash','500','1','THB'],
      ['ADD','contra-v1-transfers','contra-v1-transfers-cash','500','1','THB'],
    ])
    expect(transferLegs[0][0]).toBe('transfer-1')
    expect(transferLegs[1][0]).not.toBe(transferLegs[1][1])
    expect(transferLegs[1][16]).toBe('manual')
    expect(result.migrationReport?.messages).toEqual([])
    expect(result.sheets.Accounts.slice(1)).toEqual([
      ['kbank','KBank','THB','TRUE','1','FALSE'],
      ['contra-v1-transfers','Contra (old transfers)','THB','TRUE','2','TRUE'],
    ])
    expect(result.sheets.Holdings.slice(1)).toEqual([
      ['kbank-cash-thb','kbank','Cash','','THB','FALSE','FALSE'],
      ['contra-v1-transfers-cash','contra-v1-transfers','Cash','','THB','TRUE','FALSE'],
    ])
  })

  it('round trips transfer rows exactly, including a nonstandard category and source', () => {
    const transferSource: Workbook = { sheets: { Transactions_2026_11: [header,
      ['id-a','2026-11-03','03:00:00','transfer','Old label','','500','ATM withdrawal','Cash','','receipt_ai','FALSE','c','u'],
      ['id-b','2026-11-04','04:00:00','transfer','Transfer','','100','top up','TrueMoney','','receipt_ai','FALSE','c','u'],
    ] } }
    const reverted = v2.down({ sheets: v2.up(transferSource).sheets })
    expect(reverted).toEqual(transferSource)
  })

  it('matches the committed Dart cross-check fixture', () => {
    const fixture = JSON.parse(fixtureJson) as Workbook
    expect(v2.up(source).sheets).toEqual(fixture.sheets)
  })
})

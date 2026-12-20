import { describe, expect, it } from 'vitest'
import fixtureJson from '../../../../../app/test/fixtures/v2_migration_output.json?raw'
import { v2 } from './migration'
import type { Workbook } from '../types'
import type { Holding } from '../../../bridge/types'
import type { Transaction } from '../../../transactions/model'
import { groupLegs, toLegs, valueAt, type Pricing } from '../../../ledger/engine'
import { sampleHoldings } from '../../../ledger/sampleData'
import { summaryEntries } from '../../../summary/summaryEntries'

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
  it('moves every transfer from KBank to a hidden Contra leg', () => {
    const result = v2.up(source)
    const rows = result.sheets.Transactions_2026_11
    expect(rows[1].slice(4, 10)).toEqual(['ADD','kbank','kbank-cash-thb','50000','1','THB'])
    expect(rows[2].slice(4, 10)).toEqual(['REMOVE','kbank','kbank-cash-thb','120','1','THB'])
    const transferLegs = rows.filter(row => row[1] === 'transfer-1')
    expect(transferLegs).toHaveLength(2)
    expect(transferLegs.map(row => row.slice(4, 10))).toEqual([
      ['REMOVE','kbank','kbank-cash-thb','500','1','THB'],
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

  it('keeps a KBank to Contra transfer out of spending and income while balancing both accounts', () => {
    const workbook: Workbook = { sheets: { Transactions_2026_11: [header,
      ['income-1','2026-11-01','01:00:00','income','Salary','','100','','','', 'manual','FALSE','c','u'],
      ['expense-1','2026-11-02','02:00:00','expense','Food','','30','','','', 'manual','FALSE','c','u'],
      ['transfer-1','2026-11-03','03:00:00','transfer','Transfer','','20','','Cash','', 'manual','FALSE','c','u'],
    ] } }
    const migrated = v2.up(workbook).sheets.Transactions_2026_11
    const legs = toLegs(migrated.slice(1).map(row => ({
      id: row[0], groupId: row[1], date: row[2], time: row[3], direction: row[4] as 'ADD' | 'REMOVE',
      accountId: row[5], holdingId: row[6], qty: Number(row[7]), unitPrice: Number(row[8]), priceCurrency: row[9],
      category: row[10] || null, tag: row[11] || null, note: row[12], amount: Number(row[7]) * Number(row[8]),
      type: row[4] === 'ADD' ? 'income' : 'expense', source: row[16] as 'manual', dateInferred: row[17] === 'TRUE',
      destination: row[13] || null, merchant: row[13] || null, transactionNumber: row[14] || null,
    }) as Transaction))
    const contraHolding: Holding = { holdingId: 'contra-v1-transfers-cash', accountId: 'contra-v1-transfers', name: 'Cash', unit: '', priceCurrency: 'THB', archived: true, trackProfit: false }
    const holdings = [...sampleHoldings, contraHolding]
    const pricing: Pricing = { legs, holdings, prices: [] }
    expect(valueAt('kbank', '2026-11-30', pricing)).toBe(50)
    expect(valueAt('contra-v1-transfers', '2026-11-30', pricing)).toBe(20)
    const totals = summaryEntries(groupLegs(legs), new Set(['kbank', 'contra-v1-transfers']), pricing, holdings, id => id)
    expect(totals.entries.find(entry => entry.key === 'transfer-1')).toMatchObject({ kind: 'transfer', amount: 20 })
    expect(totals.entries.filter(entry => entry.kind === 'income' || entry.kind === 'expense').map(entry => entry.amount)).toEqual([30, 100])

    const transferOnly = v2.up({ sheets: { Transactions_2026_11: [header, workbook.sheets.Transactions_2026_11[3]] } })
    expect(transferOnly.sheets.Accounts.slice(1).map(row => row[0])).toEqual(['kbank', 'contra-v1-transfers'])
    expect(transferOnly.sheets.Holdings.slice(1).map(row => row[0])).toEqual(['kbank-cash-thb', 'contra-v1-transfers-cash'])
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

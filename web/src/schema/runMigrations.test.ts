import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../bridge/client', () => ({ default: { request: vi.fn() } }))
import bridge from '../bridge/client'
import { BridgeRequestError } from '../bridge/createNativeBridge'
import type { BridgeOperation, BridgeOperations, WorkbookSnapshot } from '../bridge/types'
import { runMigrations } from './runMigrations'

const legacyHeader = ['id', 'date', 'time', 'type', 'category', 'tag', 'amount', 'note', 'destination', 'transaction_number', 'source', 'date_inferred', 'created_at', 'updated_at']
const workbook: WorkbookSnapshot = {
  sheets: {
    _Metadata: [['key', 'value'], ['schema_version', '3'], ['migration_lock', 'preserve-me'], ['initialized_at', 'then']],
    Categories: [['id', 'name', 'type', 'icon_url', 'is_default', 'created_at', 'updated_at']],
    Tags: [['id', 'name', 'created_at', 'updated_at']],
    ...Object.fromEntries(Array.from({ length: 15 }, (_, index) => [
      `Transactions_2025_${String(index + 1).padStart(2, '0')}`,
      index === 0
        ? [legacyHeader, ['t-transfer', '2025-01-03', '12:00:00', 'transfer', 'Transfer', '', '10', 'transfer', 'cash', '', '', 'false', '', '']]
        : index === 1 ? [] : [legacyHeader],
    ])),
  },
}

describe('runMigrations', () => {
  const calls: { operation: BridgeOperation; payload: unknown }[] = []
  let failWrite: Error | undefined

  beforeEach(() => {
    calls.length = 0
    failWrite = undefined
    vi.spyOn(bridge, 'request').mockImplementation(async (operation, payload) => {
      calls.push({ operation, payload })
      if (operation === 'schema.getInfo') return { version: 1, latest: 2, locked: false } as BridgeOperations['schema.getInfo']['result']
      if (operation === 'schema.acquireLock') return { acquired: true, lockToken: 'token' } as BridgeOperations['schema.acquireLock']['result']
      if (operation === 'sheet.backupCopy') return { url: 'https://drive.test/backup' } as BridgeOperations['sheet.backupCopy']['result']
      if (operation === 'sheet.listTabs') return Object.keys(workbook.sheets) as BridgeOperations['sheet.listTabs']['result']
      if (operation === 'sheet.readWorkbook') return workbook as BridgeOperations['sheet.readWorkbook']['result']
      if (operation === 'sheet.writeWorkbook' && failWrite) throw failWrite
      return {} as BridgeOperations[typeof operation]['result']
    })
  })

  it('writes the fully migrated 15-month workbook once with format version 2 in metadata', async () => {
    await expect(runMigrations()).resolves.toMatchObject({ upgraded: true })
    const writes = calls.filter(call => call.operation === 'sheet.writeWorkbook')
    expect(writes).toHaveLength(1)
    expect(calls.some(call => call.operation === 'schema.setVersion')).toBe(false)
    const written = (writes[0].payload as BridgeOperations['sheet.writeWorkbook']['payload']).workbook.sheets
    expect(written._Metadata).toEqual([
      ['key', 'value'], ['migration_lock', 'preserve-me'], ['initialized_at', 'then'], ['format_version', '2'],
    ])
    const transactionTabs = Object.entries(written).filter(([name]) => name.startsWith('Transactions_'))
    expect(transactionTabs).toHaveLength(15)
    expect(transactionTabs.every(([, rows]) => rows[0]?.length === 20 && rows[0][1] === 'group_id' && rows[0][13] === 'merchant')).toBe(true)
    expect(written['Transactions_2025_01']?.some(row => row[0] === 't-transfer')).toBe(true)
    expect(written.Accounts).toBeDefined()
    expect(written.Holdings).toBeDefined()
    expect(written.Prices).toBeDefined()
  })

  it('does not retry a failed write and preserves bridge detail and backup URL', async () => {
    failWrite = new BridgeRequestError('SHEETS_ERROR', 'Something went wrong. Please try again.', { type: 'GoogleApiException', message: 'Quota exceeded for writes' }, 'sheet.writeWorkbook')
    await expect(runMigrations()).rejects.toThrow(/Quota exceeded for writes.*Backup: https:\/\/drive\.test\/backup/)
    expect(calls.filter(call => call.operation === 'sheet.writeWorkbook')).toHaveLength(1)
  })
})

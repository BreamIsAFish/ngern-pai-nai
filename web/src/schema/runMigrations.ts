import bridge from '../bridge/client'
import { migrations } from './migrations'
import type { Migration, Workbook } from './migrations/types'

export const LATEST_FORMAT_VERSION = 2

const readWorkbook = async (): Promise<Workbook> => {
  const sheetNames = await bridge.request('sheet.listTabs', {})
  return bridge.request('sheet.readWorkbook', { sheetNames })
}

const withSchemaVersion = (workbook: Workbook, version: number): Workbook => {
  const metadata = (workbook.sheets._Metadata ?? []).map(row => [...row])
  if (metadata.length === 0) metadata.push(['key', 'value'])
  const set = (key: string, value: string) => {
    const index = metadata.findIndex(row => row[0] === key)
    if (index >= 0) metadata[index] = [key, value, ...metadata[index].slice(2)]
    else metadata.push([key, value])
  }
  const remove = (key: string) => {
    for (let i = metadata.length - 1; i >= 0; i--) if (metadata[i][0] === key) metadata.splice(i, 1)
  }
  if (version === 1) { set('schema_version', '3'); remove('format_version') }
  else { set('format_version', String(version)); remove('schema_version') }
  return { sheets: { ...workbook.sheets, _Metadata: metadata } }
}

const errorDetail = (error: unknown): string => {
  if (error instanceof Error) {
    const bridgeError = error as Error & { code?: unknown; data?: unknown }
    const data = bridgeError.data
    if (data && typeof data === 'object') {
      const detail = data as Record<string, unknown>
      const message = typeof detail.message === 'string' ? detail.message : ''
      const type = typeof detail.type === 'string' ? detail.type : ''
      const cause = [type, message].filter(Boolean).join(': ')
      if (cause) return `${bridgeError.message}: ${cause}`
    }
    return error.message || (typeof bridgeError.code === 'string' ? bridgeError.code : String(error))
  }
  return String(error)
}

export async function runMigrations(): Promise<{ upgraded: boolean; backupUrl?: string; reports: string[] }> {
  const info = await bridge.request('schema.getInfo', {})
  if (info.version == null || info.version >= LATEST_FORMAT_VERSION || info.version >= info.latest) return { upgraded: false, reports: [] }
  if (info.locked) throw new Error('Another device is upgrading this sheet. Try again shortly.')
  const lock = await bridge.request('schema.acquireLock', {})
  if (!lock.acquired) throw new Error('Another device is upgrading this sheet. Try again shortly.')
  const lockToken = lock.lockToken
  if (!lockToken) throw new Error('Could not verify the sheet migration lock.')
  let backupUrl: string | undefined
  let migrationFailed = false
  const reports: string[] = []
  try {
    const lockedInfo = await bridge.request('schema.getInfo', {})
    if (lockedInfo.version == null || lockedInfo.version >= LATEST_FORMAT_VERSION || lockedInfo.version >= lockedInfo.latest) return { upgraded: false, reports }
    backupUrl = (await bridge.request('sheet.backupCopy', { from: lockedInfo.version, to: lockedInfo.latest })).url
    let version = lockedInfo.version
    let workbook = await readWorkbook()
    while (version < lockedInfo.latest) {
      const migration = migrations.find(item => item.from === version)
      if (!migration) throw new Error(`No migration is available from format v${version}.`)
      const upgraded = migration.up(workbook)
      workbook = { sheets: upgraded.sheets }
      reports.push(...(upgraded.migrationReport?.messages ?? []))
      version = migration.to
    }
    await bridge.request('sheet.writeWorkbook', { workbook: withSchemaVersion(workbook, version) })
    return { upgraded: true, backupUrl, reports }
  } catch (error) {
    migrationFailed = true
    const detail = errorDetail(error)
    throw new Error(`${detail}${backupUrl ? ` Backup: ${backupUrl}` : ''}`)
  } finally {
    try { await bridge.request('schema.releaseLock', { lockToken }) }
    catch (error) {
      if (!migrationFailed) {
        const detail = errorDetail(error)
        throw new Error(`${detail}${backupUrl ? ` Backup: ${backupUrl}` : ''}`)
      }
    }
  }
}

export async function rollbackTo(version: number, confirmed: boolean): Promise<{ backupUrl: string }> {
  if (!confirmed) throw new Error('Confirm the rollback in Settings before continuing.')
  const info = await bridge.request('schema.getInfo', {})
  if (info.version == null || version >= info.version) throw new Error('Invalid rollback version.')
  const lock = await bridge.request('schema.acquireLock', {})
  if (!lock.acquired) throw new Error('Another device is upgrading this sheet.')
  const lockToken = lock.lockToken
  if (!lockToken) throw new Error('Could not verify the sheet migration lock.')
  let backupUrl = ''
  try {
    const lockedInfo = await bridge.request('schema.getInfo', {})
    if (lockedInfo.version == null || version >= lockedInfo.version) throw new Error('Invalid rollback version.')
    backupUrl = (await bridge.request('sheet.backupCopy', { from: lockedInfo.version, to: version })).url
    let current = lockedInfo.version
    const original = await readWorkbook()
    let workbook = original
    while (current > version) {
      const migration = migrations.find(item => item.to === current)
      if (!migration) throw new Error(`No rollback is available from format v${current}. Backup: ${backupUrl}`)
      workbook = migration.down(workbook)
      current = migration.from
    }
    const deleteSheets = Object.keys(original.sheets).filter(name => !(name in workbook.sheets))
    await bridge.request('sheet.writeWorkbook', { workbook: withSchemaVersion(workbook, version), deleteSheets })
    return { backupUrl }
  } catch (error) {
    const detail = errorDetail(error)
    throw new Error(`${detail}${backupUrl && !detail.includes(backupUrl) ? ` Backup: ${backupUrl}` : ''}`)
  } finally { await bridge.request('schema.releaseLock', { lockToken }) }
}

export const migrationList: Migration[] = migrations

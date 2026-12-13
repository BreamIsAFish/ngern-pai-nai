import bridge from '../bridge/client'
import { migrations } from './migrations'
import type { Migration, Workbook } from './migrations/types'

export const LATEST_SCHEMA_VERSION = 5

const readWorkbook = async (): Promise<Workbook> => {
  const sheetNames = await bridge.request('sheet.listTabs', {})
  return bridge.request('sheet.readWorkbook', { sheetNames })
}

export async function runMigrations(): Promise<{ upgraded: boolean; backupUrl?: string; reports: string[] }> {
  const info = await bridge.request('schema.getInfo', {})
  if (info.version == null || info.version >= LATEST_SCHEMA_VERSION || info.version >= info.latest) return { upgraded: false, reports: [] }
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
    if (lockedInfo.version == null || lockedInfo.version >= LATEST_SCHEMA_VERSION || lockedInfo.version >= lockedInfo.latest) return { upgraded: false, reports }
    backupUrl = (await bridge.request('sheet.backupCopy', { from: lockedInfo.version, to: lockedInfo.latest })).url
    let version = lockedInfo.version
    while (version < lockedInfo.latest) {
      const migration = migrations.find(item => item.from === version)
      if (!migration) throw new Error(`No migration is available from schema v${version}.`)
      const before = await readWorkbook()
      try {
        const upgraded = migration.up(before)
        await bridge.request('sheet.writeWorkbook', { workbook: { sheets: upgraded.sheets } })
        await bridge.request('schema.setVersion', { version: migration.to })
        reports.push(...(upgraded.migrationReport?.messages ?? []))
        version = migration.to
      } catch (error) {
        await bridge.request('sheet.writeWorkbook', { workbook: before })
        throw error
      }
    }
    return { upgraded: true, backupUrl, reports }
  } catch (error) {
    migrationFailed = true
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`${detail}${backupUrl ? ` Backup: ${backupUrl}` : ''}`)
  } finally {
    try {
      await bridge.request('schema.releaseLock', { lockToken })
    } catch (error) {
      if (!migrationFailed) {
        const detail = error instanceof Error ? error.message : String(error)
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
    while (current > version) {
      const migration = migrations.find(item => item.to === current)
      if (!migration) throw new Error(`No rollback is available from schema v${current}. Backup: ${backupUrl}`)
      const before = await readWorkbook()
      try {
        const reverted = migration.down(before)
        await bridge.request('sheet.writeWorkbook', { workbook: reverted })
        await bridge.request('schema.setVersion', { version: migration.from })
        current = migration.from
      } catch (error) {
        await bridge.request('sheet.writeWorkbook', { workbook: before })
        throw error
      }
    }
    return { backupUrl }
  } finally {
    await bridge.request('schema.releaseLock', { lockToken })
  }
}

export const migrationList: Migration[] = migrations

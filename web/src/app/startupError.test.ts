import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import startupError from './startupError'

beforeEach(() => {
  vi.stubGlobal('navigator', { userAgent: 'Test WKWebView' })
})
afterEach(() => vi.unstubAllGlobals())

describe('App startup errors', () => {
  it('keeps a migration failure and its backup link available to the error toast', () => {
    expect(startupError(new Error('Could not write the upgraded sheet. Backup: https://docs.google.com/spreadsheets/d/backup/edit'))).toMatchObject({
      message: 'Could not write the upgraded sheet. Backup: https://docs.google.com/spreadsheets/d/backup/edit',
      backupUrl: 'https://docs.google.com/spreadsheets/d/backup/edit',
    })
  })
})

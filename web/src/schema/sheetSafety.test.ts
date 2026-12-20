import { describe, expect, it } from 'vitest'
import { isAllowedSheetTitle, ALLOWED_SHEET_TITLES } from './sheetSafety'

describe('sheet safety', () => {
  it('allows only the named test sheet', () => {
    expect(ALLOWED_SHEET_TITLES).toEqual(['NgernPaiNai_data', 'NgernPaiNai_data TEST 2'])
    expect(isAllowedSheetTitle('NgernPaiNai_data TEST 2')).toBe(true)
    expect(isAllowedSheetTitle('NgernPaiNai_data TEST')).toBe(false)
    expect(isAllowedSheetTitle('NgernPaiNai_data')).toBe(true)
    expect(isAllowedSheetTitle('NgernPaiNai_data backup 2026-12-20')).toBe(false)
    expect(isAllowedSheetTitle(undefined)).toBe(false)
  })
})

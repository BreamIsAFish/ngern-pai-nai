import { describe, expect, it } from 'vitest'
import { isV2SheetAllowed, V2_ALLOWED_SHEET_TITLES } from './sheetSafety'

describe('v2 sheet safety', () => {
  it('allows only the named v2 test sheet', () => {
    expect(V2_ALLOWED_SHEET_TITLES).toEqual(['NgernPaiNai_data TEST 2'])
    expect(isV2SheetAllowed('NgernPaiNai_data TEST 2')).toBe(true)
    expect(isV2SheetAllowed('NgernPaiNai_data TEST')).toBe(false)
    expect(isV2SheetAllowed('NgernPaiNai_data')).toBe(false)
    expect(isV2SheetAllowed(undefined)).toBe(false)
  })
})

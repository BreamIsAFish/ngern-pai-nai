export const ALLOWED_SHEET_TITLES = ['NgernPaiNai_data TEST 2'] as const

export const isAllowedSheetTitle = (title?: string) =>
  title != null && ALLOWED_SHEET_TITLES.includes(title as (typeof ALLOWED_SHEET_TITLES)[number])

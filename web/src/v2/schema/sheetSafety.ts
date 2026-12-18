export const V2_ALLOWED_SHEET_TITLES = ['NgernPaiNai_data TEST 2'] as const

export const isV2SheetAllowed = (title?: string) =>
  title != null && V2_ALLOWED_SHEET_TITLES.includes(title as (typeof V2_ALLOWED_SHEET_TITLES)[number])

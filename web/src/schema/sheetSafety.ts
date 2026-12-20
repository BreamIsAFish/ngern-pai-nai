// The app only writes to (and migrates) these sheets: the real data sheet and the TEST sheet used by test builds.
export const ALLOWED_SHEET_TITLES = ['NgernPaiNai_data', 'NgernPaiNai_data TEST 2'] as const

export const isAllowedSheetTitle = (title?: string) =>
  title != null && ALLOWED_SHEET_TITLES.includes(title as (typeof ALLOWED_SHEET_TITLES)[number])

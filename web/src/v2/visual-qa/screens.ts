export interface VisualQaScreen {
  actualFile: string
  id: string
  label: string
  referenceFile: string
  referenceAvailable: boolean
  route: string
}

export const visualQaScreens: VisualQaScreen[] = [
  { id: 'home-dashboard', label: 'Home / dashboard', route: '/v2/?visual=home-dashboard', referenceFile: 'IMG_1327.PNG', actualFile: 'home-dashboard.png', referenceAvailable: true },
  { id: 'home-transactions', label: 'Home / dashboard, scrolled to transactions', route: '/v2/?visual=home-dashboard&scroll=transactions', referenceFile: 'IMG_1173.png', actualFile: 'home-transactions.png', referenceAvailable: true },
  { id: 'home-month-picker', label: 'Home / month picker', route: '/v2/?visual=home-month-picker', referenceFile: 'IMG_1328.PNG', actualFile: 'home-month-picker.png', referenceAvailable: true },
  { id: 'summary', label: 'Summary', route: '/v2/?visual=summary', referenceFile: 'IMG_1174.png', actualFile: 'summary.png', referenceAvailable: true },
  { id: 'summary-categories', label: 'Summary / category list, scrolled', route: '/v2/?visual=summary-categories', referenceFile: 'IMG_1329.PNG', actualFile: 'summary-categories.png', referenceAvailable: true },
  { id: 'categories-expense', label: 'Expense categories', route: '/v2/?visual=categories-expense', referenceFile: 'IMG_1176.png', actualFile: 'categories-expense.png', referenceAvailable: true },
  { id: 'categories-income', label: 'Income categories', route: '/v2/?visual=categories-income', referenceFile: 'IMG_1177.png', actualFile: 'categories-income.png', referenceAvailable: true },
  { id: 'add-expense', label: 'Add expense', route: '/v2/?visual=add-expense', referenceFile: 'IMG_1178.png', actualFile: 'add-expense.png', referenceAvailable: true },
  { id: 'add-expense-picker', label: 'Add expense / category picker', route: '/v2/?visual=add-expense-picker', referenceFile: 'IMG_1330.PNG', actualFile: 'add-expense-picker.png', referenceAvailable: false },
  { id: 'add-expense-picker-scrolled', label: 'Add expense / category picker, scrolled', route: '/v2/?visual=add-expense-picker-scrolled', referenceFile: 'IMG_1331.PNG', actualFile: 'add-expense-picker-scrolled.png', referenceAvailable: false },
  { id: 'add-income', label: 'Add income', route: '/v2/?visual=add-income', referenceFile: 'IMG_1179.png', actualFile: 'add-income.png', referenceAvailable: true },
  { id: 'add-transfer', label: 'Add transfer', route: '/v2/?visual=add-transfer', referenceFile: 'IMG_1180.png', actualFile: 'add-transfer.png', referenceAvailable: true },
  { id: 'edit-transaction', label: 'Edit transaction', route: '/v2/?visual=edit-transaction', referenceFile: 'No reference supplied', actualFile: 'edit-transaction.png', referenceAvailable: false },
  { id: 'search', label: 'Search', route: '/v2/?visual=search', referenceFile: 'IMG_1181.png', actualFile: 'search.png', referenceAvailable: true },
  { id: 'tags', label: 'Tag manager', route: '/v2/?visual=tags', referenceFile: 'IMG_1182.png', actualFile: 'tags.png', referenceAvailable: true },
  { id: 'add-tag', label: 'Add tag', route: '/v2/?visual=add-tag', referenceFile: 'IMG_1183.png', actualFile: 'add-tag.png', referenceAvailable: true },
  { id: 'profile', label: 'Profile', route: '/v2/?visual=profile', referenceFile: 'IMG_1184.png', actualFile: 'profile.png', referenceAvailable: true },
  { id: 'meowjot-import', label: 'MeowJot import', route: '/v2/?visual=meowjot-import', referenceFile: 'No reference supplied', actualFile: 'meowjot-import.png', referenceAvailable: false },
  { id: 'receipt-source', label: 'Receipt / source chooser', route: '/v2/?visual=receipt-source', referenceFile: 'No reference supplied', actualFile: 'receipt-source.png', referenceAvailable: false },
  { id: 'receipt-results', label: 'Receipt / import results', route: '/v2/?visual=receipt-results', referenceFile: 'No reference supplied', actualFile: 'receipt-results.png', referenceAvailable: false },
  { id: 'sheet-trash', label: 'Spreadsheet recovery', route: '/v2/?visual=sheet-trash', referenceFile: 'No reference supplied', actualFile: 'sheet-trash.png', referenceAvailable: false },
]

export const currentVisualState = () => new URLSearchParams(window.location.search).get('visual')

import type { Account, Holding, Price } from '../bridge/types'

/** A leg as sent to transactions.createGroup (the bridge fills id, groupId, type and amount). */
export interface LegInput {
  date: string
  time: string
  direction: 'ADD' | 'REMOVE'
  accountId: string
  holdingId: string
  qty: number
  unitPrice: number
  priceCurrency: string
  category: string | null
  note: string
  tag: string | null
  destination: string | null
  evidenceUrl: string | null
  source: 'manual' | 'receipt_ai'
  transactionNumber?: string | null
  dateInferred?: boolean
}

export const sampleAccounts: Omit<Account, 'order'>[] = [
  { accountId: 'kbank', name: 'KBank', baseCurrency: 'THB', inDefaultBoundary: true, archived: false },
  { accountId: 'truemoney', name: 'TrueMoney', baseCurrency: 'THB', inDefaultBoundary: true, archived: false },
  { accountId: 'cash', name: 'Cash', baseCurrency: 'THB', inDefaultBoundary: true, archived: false },
  { accountId: 'dime', name: 'Dime', baseCurrency: 'USD', inDefaultBoundary: false, archived: false },
  { accountId: 'gold', name: 'Gold', baseCurrency: 'THB', inDefaultBoundary: false, archived: false },
]

export const sampleHoldings: Holding[] = [
  { holdingId: 'kbank-cash-thb', accountId: 'kbank', symbol: 'THB', name: 'Cash', unit: '', priceCurrency: 'THB', assetClass: 'cash', archived: false, trackProfit: false },
  { holdingId: 'truemoney-cash-thb', accountId: 'truemoney', symbol: 'THB', name: 'Cash', unit: '', priceCurrency: 'THB', assetClass: 'cash', archived: false, trackProfit: false },
  { holdingId: 'cash-cash-thb', accountId: 'cash', symbol: 'THB', name: 'Cash', unit: '', priceCurrency: 'THB', assetClass: 'cash', archived: false, trackProfit: false },
  { holdingId: 'dime-cash-usd', accountId: 'dime', symbol: 'USD', name: 'USD cash', unit: '', priceCurrency: 'USD', assetClass: 'cash', archived: false, trackProfit: true },
  { holdingId: 'dime-nvda', accountId: 'dime', symbol: 'NVDA', name: 'NVIDIA', unit: 'share', priceCurrency: 'USD', assetClass: 'us_stock', archived: false, trackProfit: true },
  { holdingId: 'dime-voo', accountId: 'dime', symbol: 'VOO', name: 'Vanguard S&P 500', unit: 'share', priceCurrency: 'USD', assetClass: 'us_stock', archived: false, trackProfit: true },
  { holdingId: 'gold-bar', accountId: 'gold', symbol: 'GOLD', name: 'Gold bar', unit: 'baht-weight', priceCurrency: 'THB', assetClass: 'gold', archived: false, trackProfit: true },
]

export const samplePrices: Price[] = [
  { date: '2026-11-01', holdingId: 'fx-usdthb', price: 35, priceCurrency: 'THB', source: 'manual' },
  { date: '2026-12-01', holdingId: 'fx-usdthb', price: 34.2, priceCurrency: 'THB', source: 'manual' },
  { date: '2026-12-01', holdingId: 'dime-nvda', price: 236, priceCurrency: 'USD', source: 'manual' },
  { date: '2026-12-01', holdingId: 'dime-voo', price: 512, priceCurrency: 'USD', source: 'manual' },
  { date: '2026-12-01', holdingId: 'gold-bar', price: 64000, priceCurrency: 'THB', source: 'manual' },
]

const leg = (date: string, direction: 'ADD' | 'REMOVE', accountId: string, holdingId: string, qty: number, unitPrice: number, priceCurrency: string, category: string | null, note: string, destination: string | null = null): LegInput => ({
  // 05:00 UTC is midday in Thailand, so the local day equals the date.
  date, time: '05:00:00', direction, accountId, holdingId, qty, unitPrice, priceCurrency, category, note, tag: null, destination, evidenceUrl: null, source: 'manual',
})

/** Sample groups: one createGroup call each. Dime USD never goes below zero. */
export const sampleGroups: LegInput[][] = [
  [leg('2026-10-01', 'ADD', 'dime', 'dime-cash-usd', 600, 35, 'THB', 'Adjustment', 'Opening balance')],
  [leg('2026-11-01', 'ADD', 'truemoney', 'truemoney-cash-thb', 1200, 1, 'THB', 'Adjustment', 'Opening balance')],
  [leg('2026-11-01', 'ADD', 'kbank', 'kbank-cash-thb', 45000, 1, 'THB', 'Salary', 'November salary')],
  [leg('2026-11-02', 'REMOVE', 'kbank', 'kbank-cash-thb', 120, 1, 'THB', 'Food', 'Lunch')],
  [leg('2026-11-03', 'REMOVE', 'kbank', 'kbank-cash-thb', 185, 1, 'THB', 'Transport', 'Grab')],
  [leg('2026-11-04', 'REMOVE', 'kbank', 'kbank-cash-thb', 500, 1, 'THB', null, 'Wallet top-up'), leg('2026-11-04', 'ADD', 'truemoney', 'truemoney-cash-thb', 500, 1, 'THB', null, 'Wallet top-up')],
  [leg('2026-11-05', 'REMOVE', 'kbank', 'kbank-cash-thb', 1000, 1, 'THB', null, 'ATM'), leg('2026-11-05', 'ADD', 'cash', 'cash-cash-thb', 1000, 1, 'THB', null, 'ATM')],
  [leg('2026-11-05', 'REMOVE', 'cash', 'cash-cash-thb', 90, 1, 'THB', 'Food', 'Street food')],
  [leg('2026-11-06', 'REMOVE', 'truemoney', 'truemoney-cash-thb', 165, 1, 'THB', 'Food', 'Lunch')],
  [leg('2026-11-07', 'REMOVE', 'kbank', 'kbank-cash-thb', 3500, 1, 'THB', null, 'Dime top-up'), leg('2026-11-07', 'ADD', 'dime', 'dime-cash-usd', 100, 35, 'THB', null, 'Dime top-up')],
  [
    leg('2026-11-10', 'REMOVE', 'dime', 'dime-cash-usd', 100, 1, 'USD', null, 'Buy NVDA'),
    leg('2026-11-10', 'ADD', 'dime', 'dime-nvda', 0.5, 200, 'USD', null, 'Buy NVDA'),
    leg('2026-11-10', 'REMOVE', 'dime', 'dime-cash-usd', 0.15, 1, 'USD', 'Fees', 'Buy NVDA', 'cost:Commission'),
  ],
  [leg('2026-11-12', 'REMOVE', 'dime', 'dime-cash-usd', 48, 1, 'USD', null, 'Buy VOO'), leg('2026-11-12', 'ADD', 'dime', 'dime-voo', 0.1, 480, 'USD', null, 'Buy VOO')],
  [leg('2026-11-15', 'REMOVE', 'kbank', 'kbank-cash-thb', 2505, 1, 'THB', null, 'Gold bar'), leg('2026-11-15', 'ADD', 'gold', 'gold-bar', 0.04, 62625, 'THB', null, 'Gold bar')],
  [
    leg('2026-12-01', 'ADD', 'dime', 'dime-cash-usd', 2, 1, 'USD', 'Dividend', 'VOO dividend'),
    leg('2026-12-01', 'REMOVE', 'dime', 'dime-cash-usd', 0.3, 1, 'USD', 'Tax', 'VOO dividend', 'cost:Withholding tax'),
  ],
]

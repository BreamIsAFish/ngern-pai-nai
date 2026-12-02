export interface Leg {
  id: string; groupId: string; date: string; direction: 'ADD' | 'REMOVE'; accountId: string | null
  holdingId: string; qty: number; unitPrice: number; priceCurrency: string; category: string | null
}
export interface PricePoint { date: string; holdingId: string; price: number; priceCurrency: string }
export type GroupClass = 'expense' | 'income' | 'transfer' | 'moved-out' | 'moved-in' | 'adjustment' | 'hidden'

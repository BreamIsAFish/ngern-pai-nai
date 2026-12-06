import { localDateValue } from '../transactions/time'

const formatter = (digits: number) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: digits })
const two = formatter(2)

/** ฿1,234.5 or −฿1,234.5 (never "฿-1,234"). */
export function thb(value: number, digits = 2): string {
  const text = formatter(digits).format(Math.abs(value))
  return `${value < 0 && Math.abs(value) >= 0.005 ? '−' : ''}฿${text}`
}

export const signedThb = (value: number) => `${value > 0.004 ? '+' : ''}${thb(value)}`

export function money(value: number, currency: string): string {
  const code = currency.toUpperCase()
  const sign = value < 0 ? '−' : ''
  if (code === 'THB') return `${sign}฿${two.format(Math.abs(value))}`
  if (code === 'USD') return `${sign}$${two.format(Math.abs(value))}`
  return `${sign}${two.format(Math.abs(value))} ${code}`
}

export const quantity = (value: number) => formatter(6).format(value)

export function dayLabel(value: string, today = localDateValue()): string {
  const yesterday = new Date(`${today}T12:00:00`)
  yesterday.setDate(yesterday.getDate() - 1)
  if (value === today) return 'Today'
  if (value === localDateValue(yesterday)) return 'Yesterday'
  return new Date(`${value}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

export const shortDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

export const monthLabel = (month: string) => new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' }).format(new Date(`${month}-01T12:00:00`))

export function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const date = new Date(year, monthNumber - 1 + delta, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

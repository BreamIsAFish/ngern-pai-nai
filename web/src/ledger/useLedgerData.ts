import { useCallback, useMemo, useState } from 'react'
import bridge from '../bridge/client'
import type { Account, Holding, Price } from '../bridge/types'
import mapTransaction, { type Transaction } from '../transactions/model'
import { groupLegs, toLegs, type Pricing } from './engine'

export interface LedgerData {
  rows: Transaction[]
  accounts: Account[]
  holdings: Holding[]
  prices: Price[]
  pricing: Pricing
  groups: ReturnType<typeof groupLegs>
  loaded: boolean
}

/** Every saved transaction tab, read 12 months per request (the native limit). */
async function readAllRows(): Promise<{ rows: Transaction[]; skipped: number }> {
  const tabs = await bridge.request('sheet.listTabs', {})
  const months = tabs.filter(name => /^Transactions_\d{4}_\d{2}$/.test(name)).map(name => name.replace('Transactions_', '')).sort()
  const chunks: string[][] = []
  for (let index = 0; index < months.length; index += 12) chunks.push(months.slice(index, index + 12))
  const results = await Promise.all(chunks.map(utcMonths => bridge.request('transactions.list', { utcMonths })))
  return { rows: results.flatMap(result => result.transactions.map(mapTransaction)), skipped: results.reduce((sum, result) => sum + result.skippedRows, 0) }
}

/** Loads accounts, holdings, prices and all transactions, and derives the ledger from them. */
export default function useLedgerData() {
  const [rows, setRows] = useState<Transaction[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [prices, setPrices] = useState<Price[]>([])
  const [loaded, setLoaded] = useState(false)

  const reload = useCallback(async () => {
    const [all, accountRows, holdingRows, priceRows] = await Promise.all([
      readAllRows(), bridge.request('accounts.list', {}), bridge.request('holdings.list', {}), bridge.request('prices.list', {}),
    ])
    setRows(all.rows); setAccounts(accountRows); setHoldings(holdingRows); setPrices(priceRows); setLoaded(true)
    return { skipped: all.skipped }
  }, [])

  const clear = useCallback(() => { setRows([]); setLoaded(false) }, [])
  const legs = useMemo(() => toLegs(rows), [rows])
  const pricing = useMemo<Pricing>(() => ({ legs, prices, holdings }), [legs, prices, holdings])
  const groups = useMemo(() => groupLegs(legs), [legs])
  const data: LedgerData = { rows, accounts, holdings, prices, pricing, groups, loaded }
  return { data, reload, clear, setHoldings, setPrices }
}

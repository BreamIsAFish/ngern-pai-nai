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

/** Every saved transaction tab, fetched by the native gateway in one batchGet. */
async function readAllRows(force = false): Promise<{ rows: Transaction[]; skipped: number }> {
  const tabs = await bridge.request('sheet.listTabs', { force })
  const months = tabs.filter(name => /^Transactions_\d{4}_\d{2}$/.test(name)).map(name => name.replace('Transactions_', '')).sort()
  const result = await bridge.request('transactions.list', { utcMonths: months, force })
  return { rows: result.transactions.map(mapTransaction), skipped: result.skippedRows }
}

/** Loads accounts, holdings, prices and all transactions, and derives the ledger from them. */
export default function useLedgerData() {
  const [rows, setRows] = useState<Transaction[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [prices, setPrices] = useState<Price[]>([])
  const [loaded, setLoaded] = useState(false)

  const reload = useCallback(async (force = false) => {
    const [all, tables] = await Promise.all([readAllRows(force), bridge.request('data.initialTables', { force })])
    setRows(all.rows); setAccounts(tables.accounts); setHoldings(tables.holdings); setPrices(tables.prices); setLoaded(true)
    return { skipped: all.skipped, categories: tables.categories, tags: tables.tags }
  }, [])

  const reloadTables = useCallback(async (force = false) => {
    const tables = await bridge.request('data.initialTables', { force })
    setAccounts(tables.accounts); setHoldings(tables.holdings); setPrices(tables.prices)
  }, [])

  const clear = useCallback(() => { setRows([]); setLoaded(false) }, [])
  const legs = useMemo(() => toLegs(rows), [rows])
  const pricing = useMemo<Pricing>(() => ({ legs, prices, holdings, accounts }), [legs, prices, holdings, accounts])
  const groups = useMemo(() => groupLegs(legs), [legs])
  const data: LedgerData = { rows, accounts, holdings, prices, pricing, groups, loaded }
  return { data, reload, reloadTables, clear, setHoldings, setPrices }
}

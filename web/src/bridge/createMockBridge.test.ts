import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { BridgeClient } from './types'

let createMockBridge: () => BridgeClient

beforeAll(async () => {
  vi.stubGlobal('window', { location: { search: '' }, setTimeout: globalThis.setTimeout })
  createMockBridge = (await import('./createMockBridge')).default
})
afterAll(() => vi.unstubAllGlobals())

describe('transactions.update', () => {
  it('changes type in place, preserves id and creation time, and refreshes the update time', async () => {
    window.location.search = '?visual=home-dashboard'
    const bridge = createMockBridge()
    const utcMonths = [new Date().toISOString().slice(0, 7).replace('-', '_')]
    const before = await bridge.request('transactions.list', { utcMonths })
    const original = before.transactions.find((transaction) => transaction.id === 'mock-1')!
    const { id, createdAt, updatedAt, ...input } = original
    const updated = await bridge.request('transactions.update', {
      id, sourceUtcMonth: utcMonths[0],
      transaction: { ...input, type: 'transfer', category: 'Transfer', tag: null, destination: 'Savings' },
    })

    expect(updated).toEqual({ ...original, type: 'transfer', category: 'Transfer', destination: 'Savings', groupId: id, direction: 'REMOVE', accountId: 'kbank', holdingId: 'kbank-cash-thb', qty: original.amount, unitPrice: 1, priceCurrency: 'THB', evidenceUrl: null, updatedAt: expect.any(String) })
    expect(updated.id).toBe(id)
    expect(updated.createdAt).toBe(createdAt)
    expect(new Date(updated.updatedAt).getTime()).toBeGreaterThan(new Date(updatedAt).getTime())
    const after = await bridge.request('transactions.list', { utcMonths })
    expect(after.transactions).toHaveLength(before.transactions.length)
    expect(after.transactions.filter((transaction) => transaction.id === id)).toEqual([updated])
    expect(after.transactions.filter((transaction) => transaction.id !== id)).toEqual(before.transactions.filter((transaction) => transaction.id !== id))
  })

  it('does not insert a row when the update id is missing', async () => {
    const bridge = createMockBridge()
    const utcMonths = [new Date().toISOString().slice(0, 7).replace('-', '_')]
    const before = await bridge.request('transactions.list', { utcMonths })
    await expect(bridge.request('transactions.update', {
      id: 'missing', sourceUtcMonth: utcMonths[0], transaction: before.transactions[0],
    })).rejects.toMatchObject({ name: 'BridgeRequestError', message: 'Transaction not found.', code: 'MOCK_ERROR', operation: 'transactions.update' })
    expect(await bridge.request('transactions.list', { utcMonths })).toEqual(before)
  })
})

describe('account and investment sample data', () => {
  it('reports the ledger capability and allowed test sheet title', async () => {
    const bridge = createMockBridge()
    await expect(bridge.request('app.capabilities', {})).resolves.toEqual({ ledgerVersion: 2, configuredSheetTitle: 'NgernPaiNai_data TEST 2' })
    await expect(bridge.request('schema.getInfo', {})).resolves.toMatchObject({ title: 'NgernPaiNai_data TEST 2' })
  })

  it('provides the sample accounts, holdings, and dated prices in a browser', async () => {
    const bridge = createMockBridge()
    const accounts = await bridge.request('accounts.list', {})
    const holdings = await bridge.request('holdings.list', {})
    const prices = await bridge.request('prices.list', {})
    const transactions = await bridge.request('transactions.list', { utcMonths: ['2026_10', '2026_11', '2026_12'] })
    expect(accounts.map(item => item.name)).toEqual(['KBank', 'TrueMoney', 'Cash', 'Dime', 'Gold'])
    expect(holdings.map(item => item.holdingId)).toContain('dime-nvda')
    expect(holdings.map(item => item.holdingId)).toContain('gold-bar')
    expect(prices.filter(item => item.holdingId === 'fx-usdthb').map(item => item.price)).toEqual([35, 34.2])
    expect(prices.find(item => item.holdingId === 'gold-bar' && item.source === 'manual')?.price).toBe(64000)
    const nvda = transactions.transactions.filter(item => item.holdingId === 'dime-nvda')
    expect(nvda.map(item => item.qty)).toEqual([0.5])
    // The NVDA buy is one group with the commission as an ordinary cash removal.
    expect(transactions.transactions.filter(item => item.groupId === nvda[0].groupId).map(item => [item.direction, item.holdingId, item.amount])).toEqual([
      ['REMOVE', 'dime-cash-usd', 100.15], ['ADD', 'dime-nvda', 100.15],
    ])
  })

  it('clears test ledger data while preserving categories and tags', async () => {
    window.location.search = '?testSheet=NgernPaiNai_data%20TEST'
    const bridge = createMockBridge()
    await expect(bridge.request('testData.clear', {})).resolves.toEqual({ cleared: true })
    expect(await bridge.request('accounts.list', {})).toEqual([])
    expect(await bridge.request('holdings.list', {})).toEqual([])
    expect(await bridge.request('prices.list', {})).toEqual([])
    expect(await bridge.request('categories.list', {})).not.toEqual([])
    expect(await bridge.request('tags.list', {})).not.toEqual([])
    window.location.search = '?testSheet=NgernPaiNai_data'
    const realSheetBridge = createMockBridge()
    await expect(realSheetBridge.request('testData.clear', {})).rejects.toMatchObject({ code: 'INVALID_REQUEST' })
  })

  it('blocks data changes when the mock sheet is ahead of the app', async () => {
    const bridge = createMockBridge()
    await bridge.request('schema.setVersion', { version: 7 })
    await expect(bridge.request('accounts.create', { account: { name: 'Later', baseCurrency: 'THB', inDefaultBoundary: false, order: 6, archived: false } }))
      .rejects.toMatchObject({ code: 'UPDATE_REQUIRED' })
  })

  it('refuses to delete accounts and holdings referenced by transaction legs', async () => {
    const bridge = createMockBridge()

    await expect(bridge.request('accounts.delete', { accountId: 'kbank' }))
      .rejects.toMatchObject({ code: 'IN_USE' })
    await expect(bridge.request('holdings.delete', { holdingId: 'dime-nvda' }))
      .rejects.toMatchObject({ code: 'IN_USE' })
  })

  it('deletes an unused account together with its holdings', async () => {
    const bridge = createMockBridge()
    const account = await bridge.request('accounts.create', {
      account: { name: 'Unused', baseCurrency: 'THB', inDefaultBoundary: false, order: 9, archived: false },
    })
    await bridge.request('holdings.create', {
      holding: { accountId: account.accountId, name: 'Test', unit: 'share', priceCurrency: 'THB', archived: false, trackProfit: false },
    })

    await expect(bridge.request('accounts.delete', { accountId: account.accountId }))
      .resolves.toEqual({ accountId: account.accountId })
    expect((await bridge.request('accounts.list', {})).some(item => item.accountId === account.accountId)).toBe(false)
    expect((await bridge.request('holdings.list', {})).some(item => item.accountId === account.accountId)).toBe(false)
  })

  it('accepts account and holding currency updates', async () => {
    const bridge = createMockBridge()
    const account = await bridge.request('accounts.create', {
      account: { name: 'Wise', baseCurrency: 'THB', inDefaultBoundary: false, order: 9, archived: false },
    })
    const holding = await bridge.request('holdings.create', {
      holding: { holdingId: `${account.accountId}-cash-thb`, accountId: account.accountId, name: 'Cash', unit: '', priceCurrency: 'THB', archived: false, trackProfit: false },
    })

    await bridge.request('accounts.update', { accountId: account.accountId, account: { baseCurrency: 'USD' } })
    await bridge.request('holdings.update', { holdingId: holding.holdingId, holding: { priceCurrency: 'USD', trackProfit: true } })

    expect((await bridge.request('accounts.list', {})).find(item => item.accountId === account.accountId)?.baseCurrency).toBe('USD')
    expect((await bridge.request('holdings.list', {})).find(item => item.holdingId === holding.holdingId)).toMatchObject({ priceCurrency: 'USD', trackProfit: true })
  })
})

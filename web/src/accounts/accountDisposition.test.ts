import { describe, expect, it } from 'vitest'
import { accountDisposition } from './accountDisposition'

describe('account disposition', () => {
  it('deletes an active account with no transactions', () => {
    expect(accountDisposition(0)).toBe('delete')
  })

  it('archives an active account with transaction history', () => {
    expect(accountDisposition(1)).toBe('archive')
    expect(accountDisposition(4)).toBe('archive')
  })

  it('restores an archived account regardless of transaction history', () => {
    expect(accountDisposition(0, true)).toBe('restore')
    expect(accountDisposition(4, true)).toBe('restore')
  })
})

import { describe, expect, it } from 'vitest'
import { holdingDisposition } from './holdingDisposition'

describe('holding disposition', () => {
  it('deletes a holding with no transactions', () => {
    expect(holdingDisposition(0)).toBe('delete')
  })

  it('archives a holding with transaction history', () => {
    expect(holdingDisposition(1)).toBe('archive')
    expect(holdingDisposition(4)).toBe('archive')
  })
})

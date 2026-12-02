import { describe, expect, it } from 'vitest'
import { tierOf } from '../shared/tiers.js'

const now = new Date('2026-12-02T12:00:00Z')

describe('tierOf', () => {
  it('calcule le niveau d’activité', () => {
    expect(tierOf('2026-12-02T10:00:00Z', now)).toBe('actif')
    expect(tierOf('2026-11-25T12:00:00Z', now)).toBe('actif')
    expect(tierOf('2026-11-25T11:59:00Z', now)).toBe('recent')
    expect(tierOf('2026-11-02T12:00:00Z', now)).toBe('recent')
    expect(tierOf('2026-11-02T11:59:00Z', now)).toBe('veille')
    expect(tierOf(null, now)).toBe('veille')
    expect(tierOf('2026-12-05T00:00:00Z', now)).toBe('actif')
  })
})

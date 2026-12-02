import { describe, expect, it } from 'vitest'
import { ringArc } from '../web/src/lib/ring'

const C = 2 * Math.PI * 34

describe('ringArc', () => {
  it('total nul : aucun arc', () => {
    expect(ringArc(0, 0, 34)).toEqual({ dash: 0, gap: C })
  })
  it('proportionnel à closed/total', () => {
    const { dash, gap } = ringArc(2, 18, 34)
    expect(dash).toBeCloseTo((C * 2) / 18)
    expect(dash + gap).toBeCloseTo(C)
  })
  it('borné à 100 %', () => {
    expect(ringArc(5, 4, 34).dash).toBeCloseTo(C)
    expect(ringArc(5, 4, 34).gap).toBeCloseTo(0)
  })
})

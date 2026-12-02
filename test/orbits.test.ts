import { describe, expect, it } from 'vitest'
import { hashId, hottestId, layoutOrbits } from '../web/src/lib/orbits'
import type { HomeProject, Tier } from '../shared/types'

describe('hashId', () => {
  it('est stable et entier non signé 32 bits', () => {
    const h = hashId('my-app')
    expect(hashId('my-app')).toBe(h)
    expect(Number.isInteger(h)).toBe(true)
    expect(h).toBeGreaterThanOrEqual(0)
    expect(h).toBeLessThanOrEqual(2 ** 32)
  })
})

describe('layoutOrbits', () => {
  const veille = Array.from({ length: 15 }, (_, i) => ({ id: `p${i}`, tier: 'veille' as Tier }))
  it('15 projets en veille : angles distincts et régulièrement espacés', () => {
    const angles = layoutOrbits(veille).map((p) => p.angle).sort((a, b) => a - b)
    expect(new Set(angles).size).toBe(15)
    for (let i = 1; i < angles.length; i++) expect(angles[i] - angles[i - 1]).toBeCloseTo((2 * Math.PI) / 15)
  })
  it("ne dépend pas de l'ordre d'entrée et suit cet ordre en sortie", () => {
    const a = layoutOrbits(veille)
    const rev = [...veille].reverse()
    const b = layoutOrbits(rev)
    expect(b.map((p) => p.id)).toEqual(rev.map((p) => p.id))
    for (const p of b) expect(p.angle).toBeCloseTo(a.find((x) => x.id === p.id)!.angle)
  })
  it('un projet actif seul est à 0', () => {
    expect(layoutOrbits([{ id: 'x', tier: 'actif' }])[0].angle).toBe(0)
  })
})

describe('hottestId', () => {
  const p = (id: string, lastActivity: string | null): HomeProject => ({ id, name: id, tier: 'veille', lastActivity, branch: null, dirty: 0, lastSubject: null, openPrs: 0 })
  it('aucun projet : null', () => {
    expect(hottestId([])).toBeNull()
  })
  it("prend l'activité la plus récente, quel que soit l'ordre", () => {
    const list = [p('a', '2026-11-01T10:00:00.000Z'), p('b', '2026-12-01T09:00:00.000Z'), p('c', '2026-11-30T23:00:00.000Z')]
    expect(hottestId(list)).toBe('b')
    expect(hottestId([...list].reverse())).toBe('b')
  })
  it('les projets sans activité passent après les autres', () => {
    expect(hottestId([p('x', null), p('y', '2020-01-01T00:00:00.000Z'), p('z', null)])).toBe('y')
  })
  it('que des projets sans activité : null', () => {
    expect(hottestId([p('x', null), p('z', null)])).toBeNull()
  })
})

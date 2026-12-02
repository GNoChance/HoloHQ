import { describe, expect, it } from 'vitest'
import { labelRank, maskOverlaps, type Box } from '../web/src/lib/overlap'

const box = (x: number, y: number, w = 40, h = 20): Box => ({ x, y, w, h })

describe('labelRank', () => {
  it('chaud > actif > récent > veille, devant avant derrière', () => {
    const ranks = [
      labelRank('veille', true, true),
      labelRank('actif', false, false),
      labelRank('actif', false, true),
      labelRank('recent', false, false),
      labelRank('veille', false, false),
      labelRank('veille', false, true),
    ]
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks)
    expect(new Set(ranks).size).toBe(ranks.length)
  })
})

describe('maskOverlaps', () => {
  it('masque la moins prioritaire de deux étiquettes qui se chevauchent, quel que soit l’ordre d’entrée', () => {
    const labels = [
      { id: 'veille', rank: labelRank('veille', false, false), box: box(10, 10) },
      { id: 'actif', rank: labelRank('actif', false, false), box: box(30, 15) },
    ]
    expect(maskOverlaps(labels, [])).toEqual(new Set(['veille']))
  })

  it('une étiquette masquée ne gêne pas les suivantes', () => {
    const labels = [
      { id: 'a', rank: 1, box: box(0, 0) },
      { id: 'b', rank: 2, box: box(30, 0) },
      { id: 'c', rank: 3, box: box(60, 0) },
    ]
    expect(maskOverlaps(labels, [])).toEqual(new Set(['b']))
  })

  it('des boîtes qui se touchent sans se chevaucher restent visibles', () => {
    expect(maskOverlaps([{ id: 'a', rank: 1, box: box(0, 0) }, { id: 'b', rank: 2, box: box(40, 0) }], []).size).toBe(0)
  })

  it('la zone réservée (centre du globe) masque les étiquettes, sauf l’étiquette épinglée', () => {
    const centre = box(100, 100, 100, 50)
    const labels = [
      { id: 'chaud', rank: labelRank('actif', true, false), box: box(120, 110), pinned: true },
      { id: 'actif', rank: labelRank('actif', false, false), box: box(170, 130) },
      { id: 'loin', rank: labelRank('veille', false, false), box: box(400, 400) },
    ]
    expect(maskOverlaps(labels, [centre])).toEqual(new Set(['actif']))
  })
})

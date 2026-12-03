import { describe, expect, it } from 'vitest'
import { layoutOpenspace } from '../web/src/lib/floorOpenspace'
import type { SceneAgent, SceneZone } from '../web/src/lib/floorScene'

const agent = (id: string): SceneAgent => ({
  id, kind: 'session', parentId: null, state: 'working', label: null, role: null, model: null, task: null, action: null,
  since: '2026-12-03T11:00:00.000Z', projectId: 'p',
})
const zones = (n: number, agents: (i: number) => number): SceneZone[] =>
  Array.from({ length: n }, (_, i) => ({ id: `project-${i}`, name: `project-${i}`, big: true, tier: 'actif', agents: Array.from({ length: agents(i) }, (_, k) => agent(`project-${i}-a${k}`)), overflow: 0 }))

describe('layoutOpenspace', () => {
  type Box = { x: number; y: number; w: number; h: number }
  const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  // Trois largeurs : deux, trois et quatre îlots par rangée.
  for (const width of [700, 1100, 1500])
    for (const n of [1, 5, 12]) {
      it(`islands do not overlap and stay inside (${n} zones, width ${width})`, () => {
        const room = layoutOpenspace(zones(n, (i) => i % 7), width, 0)
        expect(room.islands).toHaveLength(n)
        expect(room.w).toBeLessThanOrEqual(width)
        for (const b of room.islands) {
          expect(b.x).toBeGreaterThanOrEqual(0)
          expect(b.y).toBeGreaterThanOrEqual(0)
          expect(b.x + b.w).toBeLessThanOrEqual(room.w)
          expect(b.y + b.h).toBeLessThanOrEqual(room.h)
        }
        for (let i = 0; i < n; i++)
          for (let j = i + 1; j < n; j++) expect(hit(room.islands[i], room.islands[j]), `${room.islands[i].id} / ${room.islands[j].id}`).toBe(false)
      })
    }

  it('cafe never overlaps an island', () => {
    for (const width of [700, 1100, 1500])
      for (let n = 0; n <= 14; n++)
        for (const h of [0, 2000]) {
          const room = layoutOpenspace(zones(n, () => 3), width, h)
          const { cafe } = room
          for (const b of room.islands) expect(hit(b, cafe), `n=${n} w=${width} ${b.id}`).toBe(false)
          // En bas à droite : rien plus à droite ni plus bas que lui.
          expect(cafe.x + cafe.w).toBe(Math.max(...room.islands.map((b) => b.x + b.w), cafe.x + cafe.w))
          expect(cafe.y + cafe.h).toBe(Math.max(...room.islands.map((b) => b.y + b.h), cafe.y + cafe.h))
          expect(cafe.x + cafe.w).toBeLessThanOrEqual(room.w)
          expect(cafe.y + cafe.h).toBeLessThanOrEqual(room.h)
        }
  })
})

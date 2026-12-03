import { describe, expect, it } from 'vitest'
import { LEAVE_MS, ellipsize, updateLeaving, withLeaving, type Scene, type SceneAgent, type SceneZone } from '../web/src/lib/floorScene'

const agent = (id: string): SceneAgent => ({
  id, kind: 'session', parentId: null, state: 'working', label: null, role: null, model: null, task: null, action: null,
  since: '2026-12-03T11:00:00.000Z', projectId: 'p',
})
const zone = (id: string, ids: string[]): SceneZone => ({ id, name: id, big: true, tier: 'actif', agents: ids.map(agent), overflow: 0 })
const scene = (...zones: SceneZone[]): Scene => ({ zones, counts: { working: 0, waiting: 0, resting: 0 } })

describe('updateLeaving', () => {
  it('an agent gone from the scene leaves for LEAVE_MS, from its zone', () => {
    const out = updateLeaving(scene(zone('p', ['a', 'b'])), scene(zone('p', ['a'])), [], 1000)
    expect(out).toEqual([{ agent: agent('b'), zoneId: 'p', until: 1000 + LEAVE_MS }])
    expect(LEAVE_MS).toBe(1200)
  })

  it('first scene: nobody leaves', () => {
    expect(updateLeaving(null, scene(zone('p', ['a'])), [], 0)).toEqual([])
  })

  it('a leaving agent keeps its end time, is dropped once it is over, and stops leaving if it comes back', () => {
    const l = updateLeaving(scene(zone('p', ['a', 'b'])), scene(zone('p', ['a'])), [], 1000)
    // Toujours absente à la scène suivante : la même sortie continue.
    expect(updateLeaving(scene(zone('p', ['a'])), scene(zone('p', ['a'])), l, 1500)).toEqual(l)
    expect(updateLeaving(scene(zone('p', ['a'])), scene(zone('p', ['a'])), l, 1000 + LEAVE_MS)).toEqual([])
    expect(updateLeaving(scene(zone('p', ['a'])), scene(zone('p', ['a', 'b'])), l, 1500)).toEqual([])
  })
})

describe('withLeaving', () => {
  it('puts leaving agents back in their zone, flagged, without touching the others', () => {
    const s = scene(zone('p', ['a']), zone('q', []))
    const out = withLeaving(s, [{ agent: agent('b'), zoneId: 'p', until: 5 }])
    expect(out.zones[0].agents.map((a) => [a.id, a.leaving ?? false])).toEqual([['a', false], ['b', true]])
    expect(out.zones[1]).toBe(s.zones[1])
    expect(withLeaving(s, [])).toBe(s)
  })

  it('skips an agent whose zone is gone, or that is back', () => {
    const s = scene(zone('p', ['b']))
    const out = withLeaving(s, [{ agent: agent('b'), zoneId: 'p', until: 5 }, { agent: agent('c'), zoneId: 'gone', until: 5 }])
    expect(out.zones[0].agents.map((a) => a.id)).toEqual(['b'])
  })
})

describe('ellipsize', () => {
  it('cuts to max columns with an ellipsis; an emoji is wider than a letter and never cut in half', () => {
    expect(ellipsize('short', 10)).toBe('short')
    expect(ellipsize('abcdefghij', 10)).toBe('abcdefghij')
    expect(ellipsize('abcdefghijk', 10)).toBe('abcdefghi…')
    expect(ellipsize('🙂'.repeat(12), 10)).toBe('🙂🙂🙂…')
  })
})

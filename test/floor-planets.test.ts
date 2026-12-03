import { describe, expect, it } from 'vitest'
import { AISLE, CELL_H, CELL_W, PLANET_MAX, PLANET_MIN, PLANET_PLAN, STATION_R, assignSlots, bubbleSize, layoutPlanets, planetAgents, planetCols, planetLabel, type Slots } from '../web/src/lib/floorPlanets'
import { assignPlaces, type Places } from '../web/src/lib/floorTower'
import { FIGURE_SCALE, TAG_MAX, bubbleRect, figureRect, overlaps, tagRect, type Rect } from '../web/src/lib/floorFigures'
import { MAX_PER_ZONE, buildScene, type SceneAgent, type SceneZone } from '../web/src/lib/floorScene'
import type { AgentState } from '../shared/types'

/** Les vérifications exhaustives prennent quelques secondes quand toute la suite tourne en parallèle. */
const SLOW = 30_000
/** Une salle par nombre de colonnes : fenêtres de 900 px (deux), 1440 px (trois) et plus (quatre). */
const WIDTHS = [540, 1033, 1250]

const agent = (id: string, o: Partial<SceneAgent> = {}): SceneAgent => ({
  id, kind: 'session', parentId: null, state: 'working', label: null, role: null, model: null, task: null, action: null,
  since: '2026-12-03T11:00:00.000Z', projectId: 'p', ...o,
})
const zone = (id: string, agents: SceneAgent[] = [], o: Partial<SceneZone> = {}): SceneZone => ({ id, name: id, big: true, tier: 'actif', agents, overflow: 0, ...o })

/** Texte de bulle le plus encombrant : deux lignes pleines. */
const longest = (a: SceneAgent) => (a.state === 'working' ? 'x'.repeat(40) : null)

/** Un élément dessiné : sa boîte, sa planète, son agent ; `round` : un disque (planète, station). */
interface Item { zone: string; agent: string | null; what: string; rect: Rect; round?: { x: number; y: number; r: number } }

/** Tout ce qu'un système dessine, aux largeurs maximales : personnages, « z », étiquettes, bulles, planètes, noms avec « +N », station. */
function draw(zones: SceneZone[], w: number, slots: Slots, places: Map<string, Places>, text = longest): Item[] {
  const room = layoutPlanets(zones, w, slots)
  const disc = (x: number, y: number, r: number) => ({ rect: { x0: x - r, x1: x + r, y0: y - r, y1: y + r }, round: { x, y, r } })
  const items: Item[] = [{ zone: 'HQ', agent: null, what: 'station', ...disc(room.station.x, room.station.y, STATION_R + 8) }]
  for (const p of room.planets) {
    const z = zones.find((q) => q.id === p.id)!
    items.push({ zone: z.id, agent: null, what: 'planet', ...disc(p.x, p.y, p.r) })
    items.push({ zone: z.id, agent: null, what: 'name', rect: planetLabel(p, 'W'.repeat(30), z.overflow ? `+${z.overflow}` : '').rect })
    const by = new Map(z.agents.map((a) => [a.id, a]))
    for (const s of planetAgents(z.agents, p, places.get(z.id)!, text)) {
      const add = (what: string, rect: Rect) => items.push({ zone: z.id, agent: s.id, what, rect })
      add('figure', { ...figureRect(s), y1: s.feet.y + 6 * FIGURE_SCALE })
      const tag = tagRect(s, s.room)
      if (tag) add('tag', tag)
      if (s.lines.length) add('bubble', bubbleRect(s, bubbleSize(s.lines), s.bubble.dx, s.bubble.lift, s.lines.length))
      if (by.get(s.id)!.state === 'resting') add('zz', { x0: s.feet.x + 9, x1: s.feet.x + 29, y0: s.feet.y - 76, y1: s.feet.y - 43 })
    }
  }
  return items
}

/** Deux éléments se touchent-ils ? Un disque compte pour un disque, pas pour son carré. */
function hit(a: Item, b: Item): boolean {
  if (!overlaps(a.rect, b.rect)) return false
  const [d, o] = a.round ? [a.round, b] : b.round ? [b.round, a] : [null, b]
  if (!d) return true
  if (o.round) return Math.hypot(d.x - o.round.x, d.y - o.round.y) < d.r + o.round.r
  const { x0, x1, y0, y1 } = o.rect
  return Math.hypot(d.x - Math.max(x0, Math.min(d.x, x1)), d.y - Math.max(y0, Math.min(d.y, y1))) < d.r
}

/** Chevauchements entre éléments de deux agents différents, ou d'un agent et du décor ; et ce qui sort du cadre. */
function clashes(items: Item[], w: number, h: number): string[] {
  const bad: string[] = []
  for (let i = 0; i < items.length; i++) {
    const a = items[i]
    if (a.rect.x0 < 0 || a.rect.y0 < 0 || a.rect.x1 > w || a.rect.y1 > h) bad.push(`${a.zone}/${a.agent} ${a.what} outside`)
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j]
      if (hit(a, b) && !(a.agent && a.agent === b.agent && a.zone === b.zone)) bad.push(`${a.zone}/${a.agent} ${a.what} on ${b.zone}/${b.agent} ${b.what}`)
    }
  }
  return bad
}

const placesOf = (zones: SceneZone[], prev = new Map<string, Places>()) => new Map(zones.map((z) => [z.id, assignPlaces(z.agents, prev.get(z.id), PLANET_PLAN)]))

describe('planets never overlap', () => {
  it('every occupancy of a planet: six places, each free or with any agent in any state', () => {
    const kinds = [null, ['session', 'working'], ['subagent', 'working'], ['session', 'waiting'], ['session', 'resting'], ['subagent', 'resting']] as const
    const slots = new Map([['p', 0]])
    const { w, h } = layoutPlanets([zone('p')], WIDTHS[0], slots)
    for (let code = 0; code < kinds.length ** MAX_PER_ZONE; code++) {
      const list: SceneAgent[] = []
      const places: Places = new Map()
      for (let p = 0, c = code; p < MAX_PER_ZONE; p++, c = Math.floor(c / kinds.length)) {
        const k = kinds[c % kinds.length]
        if (!k) continue
        list.push(agent(`a${p}`, { kind: k[0], state: k[1] }))
        places.set(`a${p}`, { place: p, sofa: false })
      }
      const bad = clashes(draw([zone('p', list, { overflow: code % 2 ? 12 : 0 })], WIDTHS[0], slots, new Map([['p', places]])), w, h)
      if (bad.length) expect(bad, code.toString(kinds.length)).toEqual([])
    }
  }, SLOW)

  it('three waiting sessions stand apart (they used to be drawn on top of each other)', () => {
    const z = [zone('p', ['a', 'b', 'c'].map((id) => agent(id, { state: 'waiting' })))]
    const spots = planetAgents(z[0].agents, layoutPlanets(z, 1033).planets[0], placesOf(z).get('p')!, longest)
    expect(new Set(spots.map((s) => `${s.feet.x},${s.feet.y}`)).size).toBe(3)
  })

  it('short bubbles and wide text stay within the bounds too', () => {
    for (const said of ['ls', 'npx vitest run', '漢字'.repeat(20), '👩‍👩‍👧'.repeat(20), 'édite src/components/floor/PlanetsView.tsx']) {
      const z = [zone('p', Array.from({ length: MAX_PER_ZONE }, (_, i) => agent(`a${i}`, { kind: i % 2 ? 'subagent' : 'session', parentId: 'a0' })))]
      const slots = assignSlots(z, new Map(), 2)
      const { w, h } = layoutPlanets(z, WIDTHS[0], slots)
      expect(clashes(draw(z, WIDTHS[0], slots, placesOf(z), () => said), w, h), said).toEqual([])
    }
    expect(TAG_MAX).toBe(23)
  })

  it('a long random run: arrivals, departures, state changes, projects that come and go. Nothing overlaps, and only what changed moves', () => {
    let seed = 21
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
    const pick = <T,>(l: readonly T[]) => l[Math.floor(rnd() * l.length)]
    const states = (kind: string): readonly AgentState[] => (kind === 'subagent' ? ['working', 'resting'] : ['working', 'waiting', 'resting'])
    for (const width of WIDTHS) {
      const cols = planetCols(width)
      let zones: SceneZone[] = []
      let slots: Slots = new Map()
      let places = new Map<string, Places>()
      let before = new Map<string, string>()
      let n = 0
      for (let step = 0; step < 800; step++) {
        const changed = new Set<string>()
        zones = zones.map((z) => ({ ...z, agents: z.agents.filter((a) => !a.leaving) }))
        const r = rnd()
        const z = zones.length ? pick(zones) : null
        const live = z?.agents ?? []
        const swap = (agents: SceneAgent[]) => (zones = zones.map((q) => (q.id === z!.id ? { ...q, agents } : q)))
        if (!z || (r < 0.08 && zones.length < 12)) zones = [...zones, zone(`z${Math.floor(rnd() * 1e6)}-${n++}`, [], { name: rnd() < 0.1 ? null : `project ${Math.floor(rnd() * 1e6)}` })]
        else if (r < 0.13 && zones.length > 1) zones = zones.filter((q) => q !== z)
        else if (r < 0.45 && live.length < MAX_PER_ZONE) {
          const sessions = live.filter((a) => a.kind === 'session')
          const kind = sessions.length && rnd() < 0.5 ? ('subagent' as const) : ('session' as const)
          swap([...live, agent(`a${n++}`, { kind, parentId: kind === 'subagent' ? pick(sessions).id : null, state: pick(states(kind)) })])
        } else if (r < 0.6 && live.length) {
          const id = pick(live).id
          swap(live.map((a) => (a.id === id ? { ...a, leaving: true } : a)))
        } else if (live.length) {
          const a = pick(live)
          changed.add(a.id)
          swap(live.map((x) => (x === a ? { ...x, state: pick(states(a.kind)), since: new Date(step * 1000).toISOString() } : x)))
        }
        slots = assignSlots(zones, slots, cols)
        places = placesOf(zones, places)
        const { w, h } = layoutPlanets(zones, width, slots)
        const items = draw(zones, width, slots, places)
        expect(clashes(items, w, h), `width ${width}, step ${step}`).toEqual([])
        // Chaque agent présent est dessiné ; personne d'autre que l'agent qui change d'état ne bouge, ni planète ni nom.
        for (const q of zones) for (const a of q.agents) expect(items.some((i) => i.agent === a.id), `${a.id} drawn`).toBe(true)
        const after = new Map(items.filter((i) => i.zone !== 'HQ').map((i) => [`${i.zone}/${i.agent}/${i.what}`, i.what === 'planet' ? `${i.round!.x},${i.round!.y}` : i.what === 'name' ? `${i.rect.y0}` : JSON.stringify(i.rect)]))
        for (const [key, was] of before) if (after.has(key) && !changed.has(key.split('/')[1])) expect(after.get(key), `width ${width}, step ${step}: ${key}`).toBe(was)
        before = after
      }
    }
  }, SLOW)
})

describe('planet places', () => {
  it('a state change keeps the place: a step towards the planet or away from it', () => {
    const list = [agent('s1'), agent('c1', { kind: 'subagent', parentId: 's1' }), agent('s2')]
    const first = assignPlaces(list, undefined, PLANET_PLAN)
    const at = { x: 500, y: 200 }
    const reach = (state: AgentState) => {
      const now = list.map((a) => (a.id === 's1' ? { ...a, state } : a))
      const places = assignPlaces(now, first, PLANET_PLAN)
      expect(places).toEqual(first)
      const s = planetAgents(now, at, places, longest).find((x) => x.id === 's1')!
      return { x: Math.abs(s.feet.x - at.x), y: s.feet.y }
    }
    expect(reach('resting').x).toBeLessThan(reach('working').x)
    // Attend ta réponse : à l'écart.
    expect(reach('waiting').x).toBeGreaterThan(reach('working').x)
    expect(new Set((['resting', 'working', 'waiting'] as const).map((s) => reach(s).y)).size).toBe(1)
  })

  it('every subagent stands next to its session, two each: the places form a ring', () => {
    const sessions = [agent('s1'), agent('s2', { since: '2026-12-03T11:01:00.000Z' })]
    const first = assignPlaces(sessions, undefined, PLANET_PLAN)
    const subs = ['s1', 's2'].flatMap((p) => ['c', 'd'].map((c, i) => agent(`${p}.${c}`, { kind: 'subagent', parentId: p, since: `2026-12-03T11:0${5 + i}:00.000Z` })))
    const later = assignPlaces([...sessions, ...subs], first, PLANET_PLAN)
    const spots = new Map(planetAgents([...sessions, ...subs], { x: 0, y: 0 }, later, longest).map((s) => [s.id, s.feet]))
    for (const c of subs) {
      const d = Math.abs(later.get(c.parentId!)!.place - later.get(c.id)!.place)
      expect(Math.min(d, MAX_PER_ZONE - d), c.id).toBe(1)
      const [a, b] = [spots.get(c.parentId!)!, spots.get(c.id)!]
      expect(Math.hypot(a.x - b.x, a.y - b.y), c.id).toBeLessThan(160)
    }
  })
})

describe('planet system', () => {
  it('two to four planets per row, at their real size from a 900 px window', () => {
    expect([300, 540, 876, 1033, 1168, 3000].map(planetCols)).toEqual([2, 2, 3, 3, 4, 4])
    // 596 px de large à 900 px : une bulle (9 px × 1,2) y fait au moins 10,5 px.
    expect((596 / layoutPlanets([zone('a')], 540).w) * 9 * FIGURE_SCALE).toBeGreaterThanOrEqual(10.5)
    expect(CELL_W * 2).toBeLessThanOrEqual(596)
  })

  it('planets surround the station: odd rows from the centre, even rows from the edges', () => {
    const rows = (n: number, cols: number) => [...assignSlots(Array.from({ length: n }, (_, i) => zone(`z${i}`)), new Map(), cols).values()].sort((a, b) => a - b)
    expect(rows(1, 3)).toEqual([1])
    expect(rows(2, 3)).toEqual([0, 2])
    expect(rows(4, 3)).toEqual([0, 1, 2, 4])
    expect(rows(5, 3)).toEqual([0, 1, 2, 3, 5])
    expect(rows(3, 2)).toEqual([0, 1, 2])
  })

  it('a planet keeps its slot when another appears or leaves; a newcomer takes a free one', () => {
    for (const cols of [2, 3, 4]) {
      let slots: Slots = new Map()
      for (const ids of [['b', 'd'], ['a', 'b', 'd'], ['a', 'b', 'c', 'd', 'outside'], ['b', 'outside'], ['b', 'c', 'e', 'outside']]) {
        const next = assignSlots(ids.map((id) => zone(id)), slots, cols)
        expect([...next.keys()].sort()).toEqual(ids)
        expect(new Set(next.values()).size).toBe(ids.length)
        for (const id of ids) if (slots.has(id)) expect(next.get(id), `${cols} cols, ${id}`).toBe(slots.get(id))
        slots = next
      }
    }
  })

  it('radius grows with agents, without moving the planet', () => {
    const at = (count: number, overflow = 0) => layoutPlanets([zone('p', Array.from({ length: count }, (_, i) => agent(`a${i}`)), { overflow })], 1033).planets[0]
    const all = [0, 1, 3, 5, 6].map((n) => at(n))
    expect(all[0].r).toBe(PLANET_MIN)
    expect(all[4].r).toBe(PLANET_MAX)
    all.slice(1).forEach((p, i) => expect(p.r).toBeGreaterThan(all[i].r))
    expect(at(6, 9).r).toBe(PLANET_MAX)
    for (const p of all) expect([p.x, p.y]).toEqual([all[0].x, all[0].y])
  })

  it('small zones get no planet; an empty floor keeps its station in the frame', () => {
    const room = layoutPlanets([zone('b', [], { big: false })], 1033)
    expect(room.planets).toEqual([])
    expect(room.station.y + STATION_R).toBeLessThan(room.h)
    expect(room.h).toBe(CELL_H + AISLE)
  })

  it('what the scene holds is what is drawn: up to MAX_PER_ZONE agents per planet', () => {
    const scene = buildScene({
      generatedAt: '', readable: true, projects: [],
      agents: Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, kind: 'session' as const, parentId: null, projectId: null, state: 'waiting' as const, title: null, role: null, model: null, task: null, action: null, since: '', updatedAt: '' })),
    }, new Date())
    expect(assignPlaces(scene.zones[0].agents, undefined, PLANET_PLAN).size).toBe(MAX_PER_ZONE)
    expect(scene.zones[0].overflow).toBe(3)
  })
})

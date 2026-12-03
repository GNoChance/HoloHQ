import { describe, expect, it } from 'vitest'
import { layoutOpenspace } from '../web/src/lib/floorOpenspace'
import {
  CAFE_H, CAFE_PLAN, CAFE_SEATS, CAFE_W, ISLAND_H, ISLAND_HEAD, ISLAND_W, OPEN_PLAN, boxRoom, cafeAgents, cafeFurniture, deskSpot, islandAgents, islandFurniture, openCols, type Box,
} from '../web/src/lib/floorOpenspace'
import { assignPlaces, partRect, type Occupant, type Part, type Places } from '../web/src/lib/floorTower'
import { bubbleRect, bubbleWidth, figureRect, overlaps, placeBubbles, tagRect, type Rect } from '../web/src/lib/floorFigures'
import { MAX_PER_ZONE, type SceneAgent, type SceneZone } from '../web/src/lib/floorScene'
import type { AgentState } from '../shared/types'

const agent = (id: string, o: Partial<SceneAgent> = {}): SceneAgent => ({
  id, kind: 'session', parentId: null, state: 'working', label: null, role: null, model: null, task: null, action: null,
  since: '2026-12-03T11:00:00.000Z', projectId: 'p', ...o,
})
const sub = (id: string, parentId: string | null, o: Partial<SceneAgent> = {}) => agent(id, { kind: 'subagent', parentId, ...o })
const zone = (id: string, o: Partial<SceneZone> = {}): SceneZone => ({ id, name: id, big: true, tier: 'actif', agents: [], overflow: 0, ...o })
const minute = (m: number) => new Date(Date.UTC(2026, 11, 3, 11, 0) + m * 60_000).toISOString()
/** Les vérifications exhaustives prennent quelques secondes quand toute la suite tourne en parallèle. */
const SLOW = 30_000

/** Un îlot et le café d'une salle à deux îlots, ailleurs que dans le coin (aucune coordonnée nulle). */
const ROOM = layoutOpenspace([zone('a'), zone('b')], 1100, 0)
const ISLAND = ROOM.islands[1]
const CAFE = ROOM.cafe

describe('open space room', () => {
  it('two to four islands per row, by width', () => {
    expect([400, 700, 1100, 1500, 3000].map(openCols)).toEqual([2, 2, 3, 4, 4])
    for (const w of [700, 1100, 1500]) {
      const room = layoutOpenspace(Array.from({ length: 8 }, (_, i) => zone(`z${i}`)), w, 0)
      expect(new Set(room.islands.map((b) => b.y)).size, `w=${w}`).toBe(Math.ceil(8 / openCols(w)))
      expect(room.islands.filter((b) => b.y === room.islands[0].y), `w=${w}`).toHaveLength(openCols(w))
    }
  })

  it('islands keep a fixed size and a stable order: by project name, outside last', () => {
    const list = [zone('outside', { name: null, agents: [agent('o1')] }), zone('id-b', { name: 'beta', agents: [agent('b1'), agent('b2')] }), zone('id-a', { name: 'Alpha' }), zone('small', { big: false })]
    const room = layoutOpenspace(list, 1500, 0)
    expect(room.islands.map((b) => b.id)).toEqual(['id-a', 'id-b', 'outside'])
    for (const b of room.islands) expect([b.w, b.h]).toEqual([ISLAND_W, ISLAND_H])
    // Ni l'ordre de la scène ni le nombre d'agents ne déplacent un îlot.
    const again = layoutOpenspace([...list].reverse().map((z) => ({ ...z, agents: [] })), 1500, 0)
    expect(again.islands).toEqual(room.islands)
    expect(room.cafe).toMatchObject({ w: CAFE_W, h: CAFE_H })
  })

  it('the café never costs a full row: it takes the free end of the last row, or a row of its own height', () => {
    for (const w of [700, 1100, 1500])
      for (let n = 0; n <= 13; n++) {
        const room = layoutOpenspace(Array.from({ length: n }, (_, i) => zone(`z${String(i).padStart(2, '0')}`)), w, 0)
        const bottom = Math.max(0, ...room.islands.map((b) => b.y + b.h))
        const label = `n=${n} w=${w}`
        if (n % openCols(w) !== 0) {
          // Dans la dernière case libre : la salle s'arrête sous la dernière rangée d'îlots.
          expect(room.cafe.y + room.cafe.h, label).toBe(bottom)
          expect(room.cafe.y, label).toBeGreaterThanOrEqual(room.islands[n - 1].y)
        } else expect(room.cafe.y + room.cafe.h - bottom, label).toBeLessThanOrEqual(CAFE_H + 12 + (n === 0 ? 8 : 0))
        expect(CAFE_H).toBeLessThan(ISLAND_H)
      }
  })
})

describe('open space places', () => {
  const islandOf = (list: SceneAgent[], places: Places) => Object.fromEntries(islandAgents(list, ISLAND, places).map((o) => [o.id, o]))

  it('working and waiting agents stay at their desk; resting agents sit in the café, not on the island', () => {
    const list = [agent('s1'), agent('w1', { state: 'waiting', since: minute(1) }), agent('r1', { state: 'resting' })]
    const places = assignPlaces(list, undefined, OPEN_PLAN)
    expect(places.has('r1')).toBe(false)
    const by = islandOf(list, places)
    expect([by.s1.pose, by.w1.pose, by.r1]).toEqual(['desk', 'stand', undefined])
    expect(by.s1.feet.x).toBe(deskSpot(ISLAND, places.get('s1')!.place).spot.x)
    expect(by.w1.feet.x).toBe(deskSpot(ISLAND, places.get('w1')!.place).spot.x)
    const seats = assignPlaces(list.filter((a) => a.state === 'resting'), undefined, CAFE_PLAN)
    const [r1] = cafeAgents(list, CAFE, seats)
    expect(r1.id).toBe('r1')
    expect(r1.pose).toBe('sofa')
    expect(inBox(figureRect(r1), CAFE)).toBe(true)
  })

  it('working ↔ waiting keeps the desk; going to rest moves only that agent', () => {
    const l1 = [agent('s1', { since: minute(1) }), agent('s2', { since: minute(2) }), sub('c1', 's1', { since: minute(3) })]
    const p1 = assignPlaces(l1, undefined, OPEN_PLAN)
    const l2 = l1.map((a) => (a.id === 's1' ? { ...a, state: 'waiting' as const } : a))
    const p2 = assignPlaces(l2, p1, OPEN_PLAN)
    const l3 = l2.map((a) => (a.id === 's1' ? { ...a, state: 'working' as const } : a))
    const p3 = assignPlaces(l3, p2, OPEN_PLAN)
    for (const id of ['s1', 's2', 'c1']) expect([p2.get(id), p3.get(id)], id).toEqual([p1.get(id), p1.get(id)])
    const l4 = l3.map((a) => (a.id === 's2' ? { ...a, state: 'resting' as const } : a))
    const p4 = assignPlaces(l4, p3, OPEN_PLAN)
    expect(p4.has('s2')).toBe(false)
    for (const id of ['s1', 'c1']) expect(p4.get(id), id).toEqual(p1.get(id))
  })

  it('a subagent sits at a desk next to its session', () => {
    const l = [agent('s1', { since: minute(1) }), agent('s2', { since: minute(2) }), sub('c1', 's1', { since: minute(3) }), sub('c2', 's2', { since: minute(4) })]
    for (const list of [l, [...l].reverse()]) {
      const p = assignPlaces(list, undefined, OPEN_PLAN)
      for (const [c, s] of [['c1', 's1'], ['c2', 's2']]) {
        const a = deskSpot(ISLAND, p.get(c)!.place)
        const b = deskSpot(ISLAND, p.get(s)!.place)
        // Voisins : même rangée de postes à un pas, ou même colonne d'une rangée à l'autre.
        expect(Math.abs(p.get(c)!.place - p.get(s)!.place), c).toBe(1)
        expect(Math.abs(a.spot.x - b.spot.x) <= 100 && Math.abs(a.line - b.line) <= ISLAND_H / 2, c).toBe(true)
      }
    }
  })

  it('café seats: a newcomer takes a free seat, nobody moves, a leaving agent keeps its seat until gone', () => {
    const l1 = [agent('r1', { state: 'resting', since: minute(1) }), sub('r2', null, { state: 'resting', since: minute(2) })]
    const p1 = assignPlaces(l1, undefined, CAFE_PLAN)
    const l2 = [{ ...l1[0], leaving: true }, l1[1], agent('r3', { state: 'resting', since: minute(3) })]
    const p2 = assignPlaces(l2, p1, CAFE_PLAN)
    for (const a of l1) expect(p2.get(a.id), a.id).toEqual(p1.get(a.id))
    expect(p2.get('r3')!.place).not.toBe(p1.get('r1')!.place)
    // Café plein : un de plus n'a pas de siège (il compte dans « +N »).
    const full = Array.from({ length: CAFE_SEATS + 1 }, (_, i) => agent(`f${i}`, { state: 'resting', since: minute(i) }))
    expect(assignPlaces(full, undefined, CAFE_PLAN).size).toBe(CAFE_SEATS)
  })
})

describe('open space never overlaps', () => {
  it('every island holds the widest bubbles, whatever desks are taken', () => {
    const desk = [null, { kind: 'session', state: 'working' }, { kind: 'subagent', state: 'working' }, { kind: 'session', state: 'waiting' }] as const
    for (let code = 0; code < 4 ** MAX_PER_ZONE; code++) {
      const list: SceneAgent[] = []
      const places: Places = new Map()
      for (let p = 0, c = code; p < MAX_PER_ZONE; p++, c = Math.floor(c / 4)) {
        const d = desk[c % 4]
        if (!d) continue
        list.push(agent(`d${p}`, { kind: d.kind, state: d.state }))
        places.set(`d${p}`, { place: p, sofa: false })
      }
      checkIsland(list, places, `desks ${code.toString(4)}`, false)
    }
  }, SLOW)

  it('every mix of up to MAX_PER_ZONE agents fits its island', () => {
    for (const list of compositions()) checkIsland(list, assignPlaces(list, undefined, OPEN_PLAN), label(list))
  }, SLOW)

  it('every café occupancy fits: figures, tags and furniture apart', () => {
    for (let code = 0; code < 3 ** CAFE_SEATS; code++) {
      const list: SceneAgent[] = []
      const seats: Places = new Map()
      for (let p = 0, c = code; p < CAFE_SEATS; p++, c = Math.floor(c / 3)) {
        if (c % 3 === 0) continue
        list.push(c % 3 === 1 ? agent(`r${p}`, { state: 'resting' }) : sub(`r${p}`, null, { state: 'resting' }))
        seats.set(`r${p}`, { place: p, sofa: true })
      }
      const figs = cafeAgents(list, CAFE, seats)
      const bad: string[] = []
      apart(figs, cafeFurniture(CAFE), CAFE, `café ${code.toString(3)}`, bad)
      expect(bad).toEqual([])
    }
  }, SLOW)

  it('a long run of arrivals, departures and state changes: places hold and nothing overlaps', () => {
    let seed = 11
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
    const pick = <T,>(l: readonly T[]) => l[Math.floor(rnd() * l.length)]
    let list: SceneAgent[] = []
    let places: Places = new Map()
    let seats: Places = new Map()
    let n = 0
    for (let step = 0; step < 400; step++) {
      list = list.filter((a) => !a.leaving)
      for (let k = 0; k < 1 + Math.floor(rnd() * 2); k++) {
        const live = list.filter((a) => !a.leaving)
        const r = rnd()
        if (r < 0.4 && live.length < MAX_PER_ZONE) {
          const sessions = live.filter((a) => a.kind === 'session')
          const isSub = sessions.length > 0 && rnd() < 0.5
          const state: AgentState = isSub ? pick(['working', 'working', 'resting'] as const) : pick(['working', 'waiting', 'resting'] as const)
          list = [...list, agent(`a${n++}`, { kind: isSub ? 'subagent' : 'session', parentId: isSub ? pick(sessions).id : null, state, since: minute(step) })]
        } else if (r < 0.65 && live.length) {
          const id = pick(live).id
          list = list.map((a) => (a.id === id ? { ...a, leaving: true } : a))
        } else if (live.length) {
          const a = pick(live)
          const state: AgentState = a.kind === 'subagent' ? pick(['working', 'resting'] as const) : pick(['working', 'waiting', 'resting'] as const)
          list = list.map((x) => (x.id === a.id ? { ...x, state } : x))
        }
      }
      const next = assignPlaces(list, places, OPEN_PLAN)
      const nextSeats = assignPlaces(list.filter((a) => a.state === 'resting'), seats, CAFE_PLAN)
      const name = `step ${step}`
      for (const a of list.filter((x) => !x.leaving)) {
        const map = a.state === 'resting' ? nextSeats : next
        const was = (a.state === 'resting' ? seats : places).get(a.id)
        expect(map.has(a.id), `${name} ${a.id} has a place`).toBe(true)
        if (was) expect(map.get(a.id), `${name} ${a.id} keeps its place`).toEqual(was)
      }
      checkIsland(list, next, name)
      const bad: string[] = []
      apart(cafeAgents(list, CAFE, nextSeats), cafeFurniture(CAFE), CAFE, `${name} café`, bad)
      expect(bad).toEqual([])
      places = next
      seats = nextSeats
    }
  }, SLOW)
})

const inBox = (r: Rect, b: Box) => r.x0 >= b.x && r.x1 <= b.x + b.w && r.y0 >= b.y && r.y1 <= b.y + b.h

/**
 * Personnages et mobilier d'une case (îlot ou café) : places distinctes ; ni personnage sur un autre, ni sur un meuble
 * d'une autre place ; étiquette ni sur un personnage, ni sur une étiquette, ni sur un meuble ; meubles de deux places
 * disjoints ; tout dans la case.
 */
function apart(figs: Occupant[], parts: Part[], box: Box, name: string, bad: string[]) {
  const taken = figs.map((o) => o.place)
  if (new Set(taken).size !== taken.length) bad.push(`${name} places`)
  for (let i = 0; i < parts.length; i++) {
    if (!inBox(partRect(parts[i]), box)) bad.push(`${name} ${parts[i].cls}@${parts[i].place} outside`)
    for (let j = i + 1; j < parts.length; j++)
      if (parts[i].place !== parts[j].place && overlaps(partRect(parts[i]), partRect(parts[j]))) bad.push(`${name} furniture ${parts[i].place}/${parts[j].place}`)
  }
  for (const o of figs) {
    if (!inBox(figureRect(o), box)) bad.push(`${name} figure ${o.id} outside`)
    for (const p of parts) if (p.place !== o.place && overlaps(figureRect(o), partRect(p))) bad.push(`${name} ${o.id} on ${p.cls}@${p.place}`)
    const tag = tagRect(o)
    if (tag) {
      if (!inBox(tag, box)) bad.push(`${name} tag ${o.id} outside`)
      for (const p of parts) if (overlaps(tag, partRect(p))) bad.push(`${name} tag ${o.id} on ${p.cls}@${p.place}`)
    }
    for (const q of figs)
      if (q.id !== o.id) {
        if (o.id < q.id && overlaps(figureRect(o), figureRect(q))) bad.push(`${name} figures ${o.id}/${q.id}`)
        if (!tag) continue
        if (overlaps(tag, figureRect(q))) bad.push(`${name} tag ${o.id} on ${q.id}`)
        const other = tagRect(q)
        if (other && overlaps(tag, other)) bad.push(`${name} tags ${o.id}/${q.id}`)
      }
  }
}

/**
 * Un îlot : `apart`, plus les bulles (les plus longues, puis courtes) ni l'une sur l'autre, ni sur un personnage, une
 * étiquette ou un meuble, dans l'îlot sous le bandeau de son nom.
 */
function checkIsland(list: SceneAgent[], places: Places, name: string, short = true) {
  const bad: string[] = []
  const figs = islandAgents(list, ISLAND, places)
  const parts = islandFurniture(ISLAND)
  apart(figs, parts, ISLAND, name, bad)
  const kinds = new Map(list.map((a) => [a.id, a]))
  const widths = [(a: SceneAgent) => bubbleWidth('x'.repeat(a.kind === 'subagent' ? 24 : 40)), ...(short ? [(a: SceneAgent) => bubbleWidth('x'.repeat(a.kind === 'subagent' ? 9 : 14))] : [])]
  for (const width of widths) {
    const bubbles = new Map(figs.filter((o) => o.pose === 'desk').map((o) => [o.id, { w: width(kinds.get(o.id)!), room: boxRoom(o.feet.x, ISLAND) }]))
    const spots = placeBubbles(figs, bubbles, parts.map(partRect))
    const rects = figs.filter((o) => bubbles.has(o.id)).map((o) => ({ id: o.id, rect: bubbleRect(o, bubbles.get(o.id)!.w, spots.get(o.id)!.dx, spots.get(o.id)!.lift) }))
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) if (overlaps(rects[i].rect, rects[j].rect)) bad.push(`${name} bubbles ${rects[i].id}/${rects[j].id}`)
    for (const b of rects) {
      // Dans l'îlot, sous le bandeau de son nom.
      if (!inBox(b.rect, { ...ISLAND, y: ISLAND.y + ISLAND_HEAD, h: ISLAND.h - ISLAND_HEAD })) bad.push(`${name} bubble ${b.id} outside`)
      // Ni sur un meuble, le sien compris (écran, chaise).
      for (const p of parts) if (overlaps(b.rect, partRect(p))) bad.push(`${name} bubble ${b.id} on ${p.cls}@${p.place}`)
      for (const o of figs)
        if (o.id !== b.id) {
          if (overlaps(b.rect, figureRect(o))) bad.push(`${name} bubble ${b.id} on ${o.id}`)
          const tag = tagRect(o)
          if (tag && overlaps(b.rect, tag)) bad.push(`${name} bubble ${b.id} on tag ${o.id}`)
        }
    }
  }
  expect(bad).toEqual([])
}

const label = (l: SceneAgent[]) => l.map((a) => `${a.state.slice(0, 2)}${a.kind === 'subagent' ? 'u' : 's'}`).join(',')

/** Tous les mélanges d'au plus MAX_PER_ZONE agents, sous-agents en attente compris (que le serveur ne produit pas). */
function compositions(): SceneAgent[][] {
  const kinds: [AgentState, 'session' | 'subagent'][] = [['working', 'session'], ['working', 'subagent'], ['waiting', 'session'], ['resting', 'session'], ['resting', 'subagent'], ['waiting', 'subagent']]
  const out: SceneAgent[][] = []
  const walk = (k: number, counts: number[]) => {
    const total = counts.reduce((a, b) => a + b, 0)
    if (k === kinds.length) {
      out.push(counts.flatMap((n, i) => Array.from({ length: n }, (_, j) => agent(`${kinds[i][0]}-${kinds[i][1]}-${j}`, { state: kinds[i][0], kind: kinds[i][1], parentId: kinds[i][1] === 'subagent' ? 'working-session-0' : null, since: minute(i * 6 + j) }))))
      return
    }
    for (let n = 0; n + total <= MAX_PER_ZONE; n++) walk(k + 1, [...counts, n])
  }
  walk(0, [])
  return out
}

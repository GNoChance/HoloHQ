import { describe, expect, it } from 'vitest'
import { layoutTower } from '../web/src/lib/floorTower'
import { DESK_PLACES, PLACES, TOWER_FLOOR_H, TOWER_LABEL_W, assignPlaces, partRect, spotOf, towerAgents, towerFurniture, towerRoom, type Places } from '../web/src/lib/floorTower'
import { bubbleRect, bubbleWidth, figureRect, overlaps, placeBubbles, tagRect } from '../web/src/lib/floorFigures'
import { MAX_PER_ZONE, type SceneAgent, type SceneZone } from '../web/src/lib/floorScene'
import type { AgentState } from '../shared/types'

const agent = (id: string, o: Partial<SceneAgent> = {}): SceneAgent => ({
  id, kind: 'session', parentId: null, state: 'working', label: null, role: null, model: null, task: null, action: null,
  since: '2026-12-03T11:00:00.000Z', projectId: 'p', ...o,
})
/** Les vérifications exhaustives prennent quelques secondes quand toute la suite tourne en parallèle. */
const SLOW = 30_000

const zone = (id: string, agents = 0, o: Partial<SceneZone> = {}): SceneZone => ({
  id, name: id, big: true, tier: 'actif', agents: Array.from({ length: agents }, (_, i) => agent(`${id}-a${i}`)), overflow: 0, ...o,
})

describe('layoutTower', () => {
  const TW = 960
  const minute = (m: number) => new Date(Date.UTC(2026, 11, 3, 11, 0) + m * 60_000).toISOString()
  const sub = (id: string, parentId: string | null, o: Partial<SceneAgent> = {}) => agent(id, { kind: 'subagent', parentId, ...o })
  const floorOf = (list: SceneAgent[], places?: Places) => layoutTower([zone('p', 0, { agents: list })], TW, places && new Map([['p', places]]))[0]
  const seatsOf = (list: SceneAgent[], places: Places) => Object.fromEntries(towerAgents(list, floorOf(list, places), places).map((o) => [o.id, o]))

  it('one floor per big zone, in a stable order: by project name, outside on the ground floor', () => {
    const list = [zone('outside', 1, { name: null }), zone('id-b', 2, { name: 'beta' }), zone('id-a', 0, { name: 'Alpha' }), zone('small', 0, { big: false })]
    const floors = layoutTower(list, TW)
    expect(floors.map((f) => f.id)).toEqual(['id-a', 'id-b', 'outside'])
    // Même hauteur pour tous, empilés sans trou : la hauteur totale est la somme des étages.
    for (const [i, f] of floors.entries()) expect([f.y, f.h]).toEqual([i * TOWER_FLOOR_H, TOWER_FLOOR_H])
    // L'ordre ne dépend ni de l'ordre de la scène ni des agents.
    expect(layoutTower([...list].reverse(), TW).map((f) => f.id)).toEqual(['id-a', 'id-b', 'outside'])
  })

  it('desks never exceed MAX_PER_ZONE', () => {
    for (let n = 0; n <= MAX_PER_ZONE + 3; n++) expect(floorOf(zone('p', n).agents).desks.length, `working=${n}`).toBe(Math.min(MAX_PER_ZONE, Math.max(2, n)))
    // Un agent en attente garde son poste (il se tient à côté) ; au repos, ou parti sans place, pas de poste.
    const others = [agent('w', { state: 'waiting' }), agent('r', { state: 'resting' }), agent('x', { leaving: true })]
    expect(floorOf(others).desks).toHaveLength(2)
    expect(floorOf([...others, agent('w2', { state: 'waiting' }), agent('w3', { state: 'waiting' })]).desks).toHaveLength(3)
  })

  it('sofa never overlaps a desk, and stands on the right', () => {
    for (const list of compositions()) {
      const f = floorOf(list)
      const sofas = towerFurniture(f).filter((p) => p.cls.startsWith('floor-sofa'))
      const desks = towerFurniture(f).filter((p) => !p.cls.startsWith('floor-sofa') && p.place >= 0)
      for (const s of sofas) for (const d of desks) expect(overlaps(partRect(s), partRect(d)), label(list)).toBe(false)
      // Le siège principal est la place la plus à droite ; un seul canapé pour un seul agent au repos.
      expect(f.sofa.x).toBe(spotOf(PLACES - 1).x)
      expect(f.sofa.seats).toHaveLength(Math.max(1, list.filter((a) => a.state === 'resting').length))
    }
  })

  it('working agents sit at their desk, waiting agents stand by their own desk, resting agents sit on the sofa', () => {
    const list = [agent('s1'), agent('w1', { state: 'waiting', since: minute(1) }), agent('r1', { state: 'resting' })]
    const places = assignPlaces(list)
    const f = floorOf(list, places)
    const by = seatsOf(list, places)
    const desks = f.desks.map((d) => d.x)
    expect([by.s1.pose, by.w1.pose, by.r1.pose]).toEqual(['desk', 'stand', 'sofa'])
    expect(desks).toContain(by.s1.feet.x)
    expect(desks).toContain(by.w1.feet.x)
    expect(by.r1.feet.x).toBe(f.sofa.x)
  })

  it('a session going waiting → working keeps its desk, and nobody else moves', () => {
    const l1 = [agent('s1', { since: minute(1) }), agent('s2', { since: minute(2) }), sub('c1', 's1', { since: minute(3) })]
    const p1 = assignPlaces(l1)
    const l2 = l1.map((a) => (a.id === 's1' ? { ...a, state: 'waiting' as const, since: minute(9) } : a))
    const p2 = assignPlaces(l2, p1)
    const l3 = l2.map((a) => (a.id === 's1' ? { ...a, state: 'working' as const, since: minute(12) } : a))
    const p3 = assignPlaces(l3, p2)
    for (const id of ['s1', 's2', 'c1']) expect([p2.get(id), p3.get(id)], id).toEqual([p1.get(id), p1.get(id)])
    expect(seatsOf(l2, p2).s1.pose).toBe('stand')
  })

  it('a departure or an arrival moves nobody; a leaving agent keeps its place until it is gone', () => {
    const l1 = [agent('s1'), agent('s2', { since: minute(2) }), sub('c1', 's1', { since: minute(3) }), agent('r1', { state: 'resting' })]
    const p1 = assignPlaces(l1)
    const l2 = [...l1.map((a) => (a.id === 's2' ? { ...a, leaving: true } : a)), agent('s3', { since: minute(5) })]
    const p2 = assignPlaces(l2, p1)
    for (const a of l1) expect(p2.get(a.id), a.id).toEqual(p1.get(a.id))
    expect(p2.get('s3')!.place).not.toBe(p1.get('s2')!.place)
    const l3 = l2.filter((a) => a.id !== 's2')
    const p3 = assignPlaces(l3, p2)
    for (const a of l3) expect(p3.get(a.id), a.id).toEqual(p2.get(a.id))
  })

  it('a subagent sits at the desk next to its session', () => {
    const l = [agent('s1', { since: minute(1) }), agent('s2', { since: minute(2) }), sub('c1', 's1', { since: minute(3) }), sub('c2', 's2', { since: minute(4) }), sub('c3', 's1', { since: minute(5) })]
    for (const list of [l, [...l].reverse()]) {
      const p = assignPlaces(list)
      expect(Math.abs(p.get('c1')!.place - p.get('s1')!.place)).toBe(1)
      expect(Math.abs(p.get('c2')!.place - p.get('s2')!.place)).toBe(1)
      expect(Math.abs(p.get('c3')!.place - p.get('s1')!.place)).toBeLessThanOrEqual(2)
    }
    // Arrivé plus tard, il trouve encore libre le poste voisin de sa session : une autre session ne l'a pas pris.
    const first = assignPlaces([agent('s1'), agent('s2', { since: minute(2) }), agent('s3', { since: minute(3) })])
    const later = assignPlaces([agent('s1'), agent('s2', { since: minute(2) }), agent('s3', { since: minute(3) }), sub('c1', 's2', { since: minute(4) })], first)
    expect(Math.abs(later.get('c1')!.place - later.get('s2')!.place)).toBe(1)
  })

  it('places do not depend on the input order', () => {
    const list = [agent('s1', { since: minute(1) }), sub('c1', 's1', { since: minute(2) }), agent('w1', { state: 'waiting' }), agent('r1', { state: 'resting' }), sub('r2', null, { state: 'resting' })]
    expect(assignPlaces([...list].reverse())).toEqual(assignPlaces(list))
  })

  it('every floor holds the widest bubbles, whatever places are taken', () => {
    // Chaque poste : libre, session ou sous-agent en fonction, session en attente ; chaque place de canapé : libre ou occupée.
    const desk = [null, { kind: 'session', state: 'working' }, { kind: 'subagent', state: 'working' }, { kind: 'session', state: 'waiting' }] as const
    for (let code = 0; code < 4 ** DESK_PLACES * 4; code++) {
      const list: SceneAgent[] = []
      const places: Places = new Map()
      let c = code
      for (let p = 0; p < DESK_PLACES; p++, c = Math.floor(c / 4)) {
        const d = desk[c % 4]
        if (!d) continue
        list.push(agent(`d${p}`, { kind: d.kind, state: d.state }))
        places.set(`d${p}`, { place: p, sofa: false })
      }
      for (const p of [DESK_PLACES, DESK_PLACES + 1].filter((_, i) => (c >> i) & 1)) {
        list.push(agent(`r${p}`, { state: 'resting' }))
        places.set(`r${p}`, { place: p, sofa: true })
      }
      check(list, places, `places ${code.toString(4)}`, false)
    }
  }, SLOW)

  it('a full floor never overlaps: every mix of up to MAX_PER_ZONE agents', () => {
    for (const list of compositions(true)) check(list, assignPlaces(list), label(list))
  }, SLOW)

  it('a long run of arrivals, departures and state changes: places hold and nothing overlaps', () => {
    let seed = 7
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
    const pick = <T,>(l: readonly T[]) => l[Math.floor(rnd() * l.length)]
    let list: SceneAgent[] = []
    let places: Places = new Map()
    let n = 0
    for (let step = 0; step < 400; step++) {
      // Une sortie dure moins qu'un relevé : les partants du pas précédent ont disparu.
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
          list = list.map((x) => (x.id === a.id ? { ...x, state, since: minute(step) } : x))
        }
      }
      const next = assignPlaces(list, places)
      const name = `step ${step}`
      for (const a of list.filter((x) => !x.leaving)) {
        expect(next.has(a.id), `${name} ${a.id} has a place`).toBe(true)
        const was = places.get(a.id)
        if (was && was.sofa === (a.state === 'resting')) expect(next.get(a.id), `${name} ${a.id} keeps its place`).toEqual(was)
      }
      check(list, next, name)
      places = next
    }
  }, SLOW)

  /**
   * Rien ne se chevauche dans l'étage : places distinctes ; personnages, étiquettes (largeur maximale) et bulles (les plus
   * longues, puis courtes ; une bulle ne couvre pas non plus un meuble) ; une étiquette ne croise aucun meuble, un personnage
   * aucun meuble d'une autre place ; le mobilier de deux places ne se touche pas ; tout reste dans l'étage, à droite de la
   * colonne des noms.
   */
  function check(list: SceneAgent[], places: Places, name: string, short = true) {
    const bad: string[] = []
    const taken = [...places.values()].map((s) => s.place)
    if (new Set(taken).size !== taken.length) bad.push(`${name} places`)
    const f = floorOf(list, places)
    const figs = towerAgents(list, f, places)
    const parts = towerFurniture(f)
    for (let i = 0; i < parts.length; i++)
      for (let j = i + 1; j < parts.length; j++)
        if (parts[i].place !== parts[j].place && overlaps(partRect(parts[i]), partRect(parts[j]))) bad.push(`${name} furniture ${parts[i].place}/${parts[j].place}`)
    const kinds = new Map(list.map((a) => [a.id, a]))
    const widths = [(a: SceneAgent) => bubbleWidth('x'.repeat(a.kind === 'subagent' ? 24 : 40)), ...(short ? [(a: SceneAgent) => bubbleWidth('x'.repeat(a.kind === 'subagent' ? 9 : 14))] : [])]
    for (const width of widths) {
      const bubbles = new Map(figs.filter((o) => o.pose === 'desk').map((o) => [o.id, { w: width(kinds.get(o.id)!), room: towerRoom(o.feet.x, TW) }]))
      const spots = placeBubbles(figs, bubbles, parts.map(partRect))
      const rects = figs.filter((o) => bubbles.has(o.id)).map((o) => ({ id: o.id, rect: bubbleRect(o, bubbles.get(o.id)!.w, spots.get(o.id)!.dx, spots.get(o.id)!.lift) }))
      for (let i = 0; i < rects.length; i++)
        for (let j = i + 1; j < rects.length; j++) if (overlaps(rects[i].rect, rects[j].rect)) bad.push(`${name} bubbles`)
      for (const b of rects) {
        inside(b.rect, f, `${name} bubble ${b.id}`, bad)
        for (const p of parts) if (overlaps(b.rect, partRect(p))) bad.push(`${name} bubble ${b.id} on ${p.cls}@${p.place}`)
        for (const o of figs)
          if (o.id !== b.id) {
            if (overlaps(b.rect, figureRect(o))) bad.push(`${name} bubble ${b.id} on ${o.id}`)
            const tag = tagRect(o)
            if (tag && overlaps(b.rect, tag)) bad.push(`${name} bubble ${b.id} on tag ${o.id}`)
          }
      }
    }
    for (const o of figs) {
      inside(figureRect(o), f, `${name} figure ${o.id}`, bad)
      for (const p of parts) if (p.place !== o.place && overlaps(figureRect(o), partRect(p))) bad.push(`${name} ${o.id} on furniture ${p.cls}@${p.place}`)
      const tag = tagRect(o)
      if (tag) {
        inside(tag, f, `${name} tag ${o.id}`, bad)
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
    expect(bad).toEqual([])
  }

  /** Dans l'étage, à droite de la colonne des noms et dans la façade. */
  function inside(r: { x0: number; x1: number; y0: number; y1: number }, f: { y: number; h: number }, msg: string, bad: string[]) {
    if (r.y0 < f.y || r.y1 > f.y + f.h || r.x0 < TOWER_LABEL_W || r.x1 > TW) bad.push(`${msg} outside its floor`)
  }
  const label = (l: SceneAgent[]) => l.map((a) => `${a.state.slice(0, 2)}${a.kind === 'subagent' ? 'u' : 's'}`).join(',')

  /**
   * Tous les mélanges d'au plus MAX_PER_ZONE agents : sessions et sous-agents en fonction ou au repos, sessions en attente
   * (et, avec `all`, sous-agents en attente, que le serveur ne produit pas).
   */
  function compositions(all = false): SceneAgent[][] {
    const kinds: [AgentState, 'session' | 'subagent'][] = [['working', 'session'], ['working', 'subagent'], ['waiting', 'session'], ['resting', 'session'], ['resting', 'subagent'], ...(all ? [['waiting', 'subagent'] as [AgentState, 'subagent']] : [])]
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
})

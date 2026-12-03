import { MAX_PER_ZONE, OUTSIDE, type SceneAgent, type SceneZone } from './floorScene'
import { FIGURE_SCALE, type Placed, type Rect } from './floorFigures'

/**
 * Immeuble vu en coupe : un étage par grande zone, tous de la même hauteur, dans un ordre stable. Chaque étage a des places
 * fixes réparties sur toute sa largeur, en quinconce sur deux rangs (devant, au fond) : `MAX_PER_ZONE` places de poste,
 * puis deux places de canapé à droite. Un agent garde sa place tant qu'il est là (`assignPlaces`) ; rien d'autre ne bouge
 * quand un agent arrive, part ou change d'état. Les étiquettes « rôle · modèle » sont sur la dalle, une ligne par rang :
 * elles ne croisent ni un meuble ni un personnage, ni l'étiquette d'un voisin.
 */

/** Largeur de la colonne des noms (repère du viewBox) : rien d'autre n'y entre. */
export const TOWER_LABEL_W = 158
/** Porte de l'étage, au pied de la colonne des noms : un sous-agent qui arrive en sort. */
export const DESK_DOOR = TOWER_LABEL_W - 16
/** Marge de la façade à droite. */
export const TOWER_PAD = 10
/** Écart entre deux places voisines, qui sont toujours sur des rangs différents ; première place. */
export const CELL = 96
const FIRST = TOWER_LABEL_W + 40
/** Places d'un étage : les postes, puis deux places de canapé. */
export const DESK_PLACES = MAX_PER_ZONE
export const PLACES = DESK_PLACES + 2
/** Ordre des postes pour une nouvelle session : répartis sur la largeur, le voisin de droite libre pour ses sous-agents. */
export const SPREAD = [0, 3, 5, 1, 4, 2]
/** Profondeur du rang du fond : ses pieds sont plus haut d'autant. */
export const ROW_DEPTH = 32
/** Hauteur d'assise (chaise et canapé) au-dessus du sol du rang. */
export const SEAT = 18
/** Haut de la ligne des étiquettes de chaque rang, sous la ligne du sol (devant, fond) ; dalle qui les porte. */
export const TAG_LINE = [8, 22] as const
export const TOWER_BASE = 38
/** Hauteur de tous les étages : la plus grande nécessaire (bulles les plus longues levées sur un étage plein, voir les tests). */
export const TOWER_FLOOR_H = 232
/** Étendue d'un poste autour de la place : dossier de la chaise à gauche, bureau et écran à droite ; demi-largeur d'un canapé. */
export const DESK = { left: 12, right: 60 }
export const SOFA_HALF = 28

const S = FIGURE_SCALE

export type Row = 0 | 1
export interface Spot { x: number; row: Row; place: number }
/** Place `i` d'un étage : x fixe, la première devant, puis en alternance. */
export const spotOf = (place: number): Spot => ({ x: FIRST + place * CELL, row: place % 2 === 0 ? 0 : 1, place })

/** Place tenue par un agent, et s'il y est assis au canapé (au repos) ou à un poste (en fonction, en attente). */
export interface Seat { place: number; sofa: boolean }
export type Places = Map<string, Seat>

const bySince = (list: SceneAgent[]) => [...list].sort((a, b) => a.since.localeCompare(b.since) || (a.id < b.id ? -1 : 1))

/**
 * Plan des places d'un lieu : `desks` postes (0 à desks-1), ordre des postes pour une nouvelle session (`spread`),
 * places d'un agent au repos dans l'ordre où il les prend (`lounge` ; vide : il n'a pas de place ici ; null : au repos, il
 * garde la sienne). `ring` : les postes font un cercle, le dernier est voisin du premier.
 */
export interface PlacePlan { desks: number; spread: readonly number[]; lounge: readonly number[] | null; ring?: boolean }
/** Un étage de l'immeuble : six postes, puis le canapé et, faute de mieux, les places libres en partant de la droite. */
export const TOWER_PLAN: PlacePlan = { desks: DESK_PLACES, spread: SPREAD, lounge: Array.from({ length: PLACES }, (_, i) => PLACES - 1 - i) }

/**
 * Places des agents d'un lieu (étage, îlot, café) selon `plan`, d'après les places précédentes (`prev`).
 * Un agent présent (ou en train de partir) garde la sienne tant qu'il reste du même côté (poste ou canapé) : passer de
 * « en fonction » à « attend ta réponse » ne bouge rien.
 * Un nouveau venu prend une place libre : une session, un poste réparti sur la largeur dont le voisin de droite est libre
 * (gardé pour ses sous-agents) ; un sous-agent, le poste libre le plus proche de sa session ; un agent au repos, le canapé,
 * puis les places libres en partant de la droite (`plan.lounge`). Faute de place, il prend celle d'un agent qui part (qui n'est
 * plus dessiné) ; sinon il reste sans place.
 */
export function assignPlaces(agents: SceneAgent[], prev: Places = new Map(), plan: PlacePlan = TOWER_PLAN): Places {
  const next: Places = new Map()
  const sofaOf = (a: SceneAgent) => plan.lounge !== null && a.state === 'resting'
  const held = (p: number) => [...next.values()].some((s) => s.place === p)
  for (const a of agents) {
    const old = prev.get(a.id)
    if (old && old.sofa === sofaOf(a) && !held(old.place)) next.set(a.id, old)
  }
  const free = (p: number) => !held(p)
  const leavingAt = (p: number) => agents.find((a) => a.leaving && next.get(a.id)?.place === p)
  /** Première place libre parmi `order`, sinon celle d'un agent qui part. */
  const take = (a: SceneAgent, order: readonly number[], sofa: boolean) => {
    let p = order.find(free)
    if (p === undefined) {
      p = order.find((q) => leavingAt(q))
      if (p === undefined) return
      next.delete(leavingAt(p)!.id)
    }
    next.set(a.id, { place: p, sofa })
  }
  const desks = Array.from({ length: plan.desks }, (_, i) => i)
  const sessionAt = (p: number) => agents.some((a) => a.kind === 'session' && next.get(a.id)?.place === p && !next.get(a.id)!.sofa)
  const apart = (p: number, q: number) => {
    const d = Math.abs(p - q)
    return plan.ring ? Math.min(d, plan.desks - d) : d
  }
  const newcomers = bySince(agents.filter((a) => !next.has(a.id) && !a.leaving))
  for (const a of newcomers.filter((x) => !sofaOf(x) && x.kind === 'session')) {
    // Le moins gênant d'abord : ne pas prendre le voisin de droite d'une session, garder le sien libre.
    const cost = (p: number) => (sessionAt(p - 1) ? 2 : 0) + (p + 1 < plan.desks && !free(p + 1) ? 1 : 0)
    take(a, [...plan.spread].sort((p, q) => cost(p) - cost(q) || plan.spread.indexOf(p) - plan.spread.indexOf(q)), false)
  }
  for (const a of newcomers.filter((x) => !sofaOf(x) && x.kind === 'subagent')) {
    const parent = a.parentId === null ? undefined : next.get(a.parentId)?.place
    const near = parent === undefined ? plan.spread : [...desks].sort((p, q) => apart(p, parent) - apart(q, parent) || q - p)
    take(a, near, false)
  }
  for (const a of newcomers.filter(sofaOf)) take(a, plan.lounge ?? [], true)
  return next
}

/** Un étage : sa place verticale (hauteur fixe), ses postes et son canapé (siège principal, largeur, tous les sièges). */
export interface TowerFloor {
  id: string
  y: number
  h: number
  desks: Spot[]
  sofa: { x: number; w: number; seats: Spot[] }
}
export type Pose = 'desk' | 'stand' | 'sofa'
/** Un agent placé dans l'étage : pieds (repère du viewBox), pose, rang et place. */
export interface Occupant extends Placed { pose: Pose; row: Row; place: number }

/** Ordre stable des étages : par nom de projet, « hors projet » en bas (rez-de-chaussée). */
export const stableZones = (zones: SceneZone[]) =>
  [...zones].sort((a, b) => Number(a.id === OUTSIDE) - Number(b.id === OUTSIDE) || (a.name ?? '').localeCompare(b.name ?? '') || (a.id < b.id ? -1 : 1))

/**
 * Étages de l'immeuble, un par grande zone, de haut en bas à partir de 0 : par nom de projet, « hors projet » au
 * rez-de-chaussée (ordre stable, il ne change pas avec les agents). Tous ont la même hauteur. Postes : ceux des agents en
 * fonction ou en attente, au moins deux (`min(MAX_PER_ZONE, max(2, …))`) ; canapé : un siège par agent au repos, à droite.
 * `places` : places déjà attribuées par zone (sinon, attribuées depuis rien). Les places ne dépendent pas de la largeur `_w`
 * (gardée pour le contrat commun des rendus) : elles sont fixes, de la colonne des noms à la façade de 960.
 */
export function layoutTower(zones: SceneZone[], _w: number, places?: Map<string, Places>): TowerFloor[] {
  return stableZones(zones.filter((z) => z.big)).map((z, i) => {
    const seats = places?.get(z.id) ?? assignPlaces(z.agents)
    const at = [...seats.values()]
    const deskPlaces = at.filter((s) => !s.sofa).map((s) => s.place)
    for (const p of SPREAD) if (deskPlaces.length < 2 && !at.some((s) => s.place === p)) deskPlaces.push(p)
    const sofaPlaces = at.filter((s) => s.sofa).map((s) => s.place)
    if (sofaPlaces.length === 0) sofaPlaces.push(PLACES - 1)
    const lounge = sofaPlaces.sort((p, q) => q - p).map(spotOf)
    return {
      id: z.id, y: i * TOWER_FLOOR_H, h: TOWER_FLOOR_H,
      desks: deskPlaces.sort((p, q) => p - q).map(spotOf),
      sofa: { x: lounge[0].x, w: 2 * SOFA_HALF, seats: lounge },
    }
  })
}

/** Ligne du sol d'un étage (rang de devant). */
export const floorLine = (f: TowerFloor) => f.y + f.h - TOWER_BASE

/**
 * Agents d'un étage à leur place, ceux qui partent compris : assis au poste (en fonction), debout près de son poste
 * (attend ta réponse), au canapé (au repos). Un agent sans place (remplacé pendant sa sortie) n'est pas dessiné.
 */
export function towerAgents(agents: SceneAgent[], floor: TowerFloor, places: Places): Occupant[] {
  const fy = floorLine(floor)
  return agents.flatMap((a) => {
    const seat = places.get(a.id)
    if (!seat) return []
    const s = spotOf(seat.place)
    const pose: Pose = seat.sofa ? 'sofa' : a.state === 'working' ? 'desk' : 'stand'
    const feet = { x: s.x, y: fy - s.row * ROW_DEPTH - (pose === 'stand' ? 0 : SEAT) }
    // L'étiquette descend sur la dalle, sur la ligne de son rang : devant, elle part vers la droite ; au fond, centrée.
    const tagDrop = fy + TAG_LINE[s.row] - (feet.y + 6 * S)
    return [{ id: a.id, kind: a.kind, feet, pose, row: s.row, place: seat.place, tagSide: s.row === 0 ? 1 : 0, tagDrop }]
  })
}

/** Place libre à gauche et à droite des pieds d'un agent (repère du personnage) : de la colonne des noms à la façade. */
export function towerRoom(x: number, w: number): { left: number; right: number } {
  return { left: (x - TOWER_LABEL_W) / S, right: (w - TOWER_PAD - x) / S }
}

/** Un élément de mobilier : rectangle (repère du viewBox), classe CSS, place qu'il meuble (-1 : la porte). */
export interface Part { x: number; y: number; w: number; h: number; rx?: number; cls: string; place: number }

/** Un poste à la place `s` : chaise à gauche, bureau, clavier et écran à droite. */
export function deskParts(s: Spot, base: number): Part[] {
  const { x, place } = s
  const p = (dx: number, dy: number, w: number, h: number, cls: string, rx?: number): Part => ({ x: x + dx, y: base + dy, w, h, cls, rx, place })
  return [
    p(-12, -36, 3, 22, 'floor-chair', 1), p(-10, -18, 17, 4, 'floor-chair', 1.5), p(-1.5, -14, 3, 12, 'floor-chair'), p(-7, -3, 14, 2, 'floor-chair', 1),
    p(12, -26, 48, 4, 'floor-desk-top', 1), p(14, -22, 3, 22, 'floor-desk-leg'), p(55, -22, 3, 22, 'floor-desk-leg'),
    p(16, -28, 12, 2, 'floor-keyboard', 0.5), p(40, -31, 4, 5, 'floor-desk-leg'), p(30, -46, 24, 16, 'floor-screen', 1.5),
  ]
}

/** Un canapé à la place `s` : dossier, assise, accoudoirs, pieds. */
export function sofaParts(s: Spot, base: number): Part[] {
  const { x, place } = s
  const x0 = x - SOFA_HALF
  const x1 = x + SOFA_HALF
  const p = (px: number, dy: number, w: number, h: number, cls: string, rx?: number): Part => ({ x: px, y: base + dy, w, h, cls, rx, place })
  return [
    p(x0 + 3, -32, x1 - x0 - 6, 16, 'floor-sofa-back', 5), p(x0, -18, x1 - x0, 10, 'floor-sofa-seat', 4),
    p(x0, -24, 6, 16, 'floor-sofa-back', 3), p(x1 - 6, -24, 6, 16, 'floor-sofa-back', 3),
    p(x0 + 4, -8, 3, 8, 'floor-desk-leg'), p(x1 - 7, -8, 3, 8, 'floor-desk-leg'),
  ]
}

/** Tout le mobilier d'un étage, rang du fond d'abord (dessiné derrière) : porte, postes, canapés. */
export function towerFurniture(floor: TowerFloor): Part[] {
  const fy = floorLine(floor)
  const base = (s: Spot) => fy - s.row * ROW_DEPTH
  const door: Part = { x: DESK_DOOR - 9, y: fy - 40, w: 18, h: 40, rx: 1, cls: 'floor-door', place: -1 }
  const spots = [...floor.desks.map((s) => ({ s, desk: true })), ...floor.sofa.seats.map((s) => ({ s, desk: false }))].sort((a, b) => b.s.row - a.s.row)
  return [door, ...spots.flatMap(({ s, desk }) => (desk ? deskParts(s, base(s)) : sofaParts(s, base(s))))]
}

export const partRect = (p: Part): Rect => ({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h })


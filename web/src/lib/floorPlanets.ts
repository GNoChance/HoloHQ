import { MAX_PER_ZONE, type SceneAgent, type SceneZone } from './floorScene'
import { FIGURE_SCALE, bubbleWidth, shiftInto, type BubbleSpot, type Placed, type Point, type Rect } from './floorFigures'
import { ellipsize, textCols, wrapText } from './floorText'
import { SPREAD, stableZones, type PlacePlan, type Places } from './floorTower'

/**
 * Planètes : une case par grande zone, en grille autour de la station. Une planète garde sa case et un agent sa place tant
 * qu'ils sont là : rien d'autre ne bouge quand quelqu'un arrive, part ou change d'état. Six places entourent la planète, de
 * part et d'autre de son axe, sur trois rangs. Chaque place a sa boîte à elle pour le personnage, sa bulle (sur deux lignes)
 * et son étiquette : rien ne peut se chevaucher, quels que soient les agents, leur état et leurs textes.
 */

const S = FIGURE_SCALE

/** Rayon d'une planète sans agent, puis avec `MAX_PER_ZONE` agents ou plus. */
export const PLANET_MIN = 26
export const PLANET_MAX = 44
/** Rayon de la station centrale « HQ », et hauteur de l'allée qu'elle occupe sous la première rangée. */
export const STATION_R = 28
export const AISLE = 76
/** Écart entre une planète et son anneau, le seul décor qui tourne ; rayon de la lueur où se tiennent ses agents. */
export const RING_GAP = 8
export const GLOW_R = 124

/** Demi-largeur de ce qu'une planète dessine : la plus longue étiquette d'un côté de son axe, et `GUTTER` de chaque côté. */
const HALF = 146
const GUTTER = 2
/** Largeur minimale d'une case : deux tiennent à la taille réelle dans une fenêtre de 900 px. */
export const CELL_W = 2 * HALF
/** Colonnes de texte d'une ligne de bulle : la plus longue qui tient d'un côté. */
export const BUBBLE_COLS = 19

/** Les bulles du rang du milieu montent d'autant et ses étiquettes descendent d'autant : la planète est entre les deux. */
const MID_LIFT = 12
const MID_DROP = 16
/** Pieds de chaque rang, depuis le haut de la case : le haut, le milieu (de part et d'autre de la planète), le bas. */
const ROWS = [92, 216, 359] as const
/** Centre de la planète et ligne de base de son nom, depuis le haut de la case. */
const PLANET_Y = 192
const NAME_Y = 266
export const CELL_H = 383

/**
 * Places autour de la planète, dans le sens horaire à partir de la droite : deux places qui se suivent sont voisines.
 * Écart à l'axe selon l'état : au repos contre la planète, en fonction un pas plus loin, en attente à l'écart.
 */
const SPOTS = [
  { side: 1, row: 1 }, { side: 1, row: 2 }, { side: -1, row: 2 }, { side: -1, row: 1 }, { side: -1, row: 0 }, { side: 1, row: 0 },
] as const
const LANES = {
  mid: { resting: 72, working: 90, waiting: 108 },
  end: { resting: 40, working: 64, waiting: 88 },
} as const

/** Six places réparties comme les postes de l'immeuble ; l'état ne change pas de place (`lounge: null`). */
export const PLANET_PLAN: PlacePlan = { desks: MAX_PER_ZONE, spread: SPREAD, lounge: null, ring: true }

// ─── Cases ─────────────────────────────────────────────────────────────────────

/** Case tenue par chaque planète : rang × colonnes + colonne. */
export type Slots = Map<string, number>

/** Cases par rangée pour une salle de largeur `w` : autant qu'il en tient, de 2 à 4. */
export const planetCols = (w: number): number => Math.max(2, Math.min(4, Math.floor(w / CELL_W)))

/**
 * Case de chaque planète. Une planète présente garde la sienne ; une nouvelle prend la première libre, rangée par rangée :
 * depuis le centre si la rangée en reçoit un nombre impair, depuis les bords sinon (symétrique dans les deux cas).
 */
export function assignSlots(zones: SceneZone[], prev: Slots, cols: number): Slots {
  const big = stableZones(zones.filter((z) => z.big))
  const next: Slots = new Map(big.flatMap((z) => (prev.has(z.id) ? [[z.id, prev.get(z.id)!] as const] : [])))
  const taken = new Set(next.values())
  const far = (c: number) => Math.abs(c - (cols - 1) / 2)
  const order = Array.from({ length: big.length }, (_, row) => {
    const odd = Math.min(cols, big.length - row * cols) % 2 !== 0
    return Array.from({ length: cols }, (_, c) => c).sort((a, b) => (odd ? far(a) - far(b) : far(b) - far(a)) || a - b).map((c) => row * cols + c)
  }).flat()
  for (const z of big) {
    if (next.has(z.id)) continue
    const slot = order.find((s) => !taken.has(s))!
    next.set(z.id, slot)
    taken.add(slot)
  }
  return next
}

/** Une planète : son centre et son rayon. */
export interface PlanetSpot extends Point { id: string; r: number }
/** Le système : ses planètes, la station et sa taille (unités du viewBox). */
export interface PlanetRoom { planets: PlanetSpot[]; station: Point; w: number; h: number }

/**
 * Planètes des grandes zones dans leur case, pour une salle de largeur `w` (au moins deux cases). Le rayon croît avec les
 * agents, « +N » compris, sans rien déplacer. La page défile si le système est haut.
 */
export function layoutPlanets(zones: SceneZone[], w: number, slots?: Slots): PlanetRoom {
  const cols = planetCols(w)
  const big = zones.filter((z) => z.big)
  const at = slots ?? assignSlots(big, new Map(), cols)
  const roomW = Math.max(w, cols * CELL_W)
  const cell = roomW / cols
  const top = (row: number) => row * CELL_H + (row > 0 ? AISLE : 0)
  const planets = big.map((z) => {
    const slot = at.get(z.id)!
    const count = Math.min(z.agents.length + z.overflow, MAX_PER_ZONE)
    return { id: z.id, x: ((slot % cols) + 0.5) * cell, y: top(Math.floor(slot / cols)) + PLANET_Y, r: PLANET_MIN + ((PLANET_MAX - PLANET_MIN) * count) / MAX_PER_ZONE }
  })
  const rows = Math.max(1, ...big.map((z) => Math.floor(at.get(z.id)! / cols) + 1))
  return { planets, station: { x: roomW / 2, y: CELL_H + AISLE / 2 }, w: roomW, h: rows * CELL_H + AISLE }
}

// ─── Autour d'une planète ──────────────────────────────────────────────────────

/**
 * Un agent à sa place (pieds dans le repère du viewBox) : la place libre de son côté de la planète (`room`, repère du
 * personnage), les lignes de sa bulle et où elle se pose.
 */
export interface Satellite extends Placed { tagDrop: number; room: { left: number; right: number }; lines: string[]; bubble: BubbleSpot }

/** Agents d'une planète, ceux qui partent compris ; un agent sans place n'est pas dessiné. `text` : texte de la bulle, s'il en a une. */
export function planetAgents(agents: SceneAgent[], { x, y }: Point, places: Places, text: (a: SceneAgent) => string | null): Satellite[] {
  return agents.flatMap((a) => {
    const seat = places.get(a.id)
    if (!seat) return []
    const { side, row } = SPOTS[seat.place]
    const mid = row === 1
    const feet = { x: x + side * LANES[mid ? 'mid' : 'end'][a.state], y: y - PLANET_Y + ROWS[row] }
    const [x0, x1] = side > 0 ? [x + GUTTER, x + HALF - GUTTER] : [x - HALF + GUTTER, x - GUTTER]
    const room = { left: (feet.x - x0) / S, right: (x1 - feet.x) / S }
    const said = text(a)
    const lines = said ? wrapText(said, BUBBLE_COLS) : []
    const bubble = { dx: lines.length ? shiftInto(bubbleSize(lines), room) : 0, lift: mid ? MID_LIFT : 0 }
    return [{ id: a.id, kind: a.kind, feet, tagSide: 0 as const, tagDrop: mid ? MID_DROP : 0, room, lines, bubble }]
  })
}

/** Largeur d'une bulle de plusieurs lignes. */
export const bubbleSize = (lines: string[]): number => Math.max(0, ...lines.map(bubbleWidth))

/** Nom d'une planète : au plus tant de colonnes ; chasse d'une colonne (13 px mono, espacé de 0,1 em). */
const NAME_MAX = 20
const NAME_COL = 9.1
const MORE_COL = 7.8

/** Nom d'une planète et « +N » (chaîne vide sans débordement), centrés ensemble sous elle : textes et boîte. */
export function planetLabel({ x, y }: Point, name: string, more: string): { name: string; y: number; rect: Rect } {
  const short = ellipsize(name, NAME_MAX)
  const half = (textCols(short) * NAME_COL + (more ? (textCols(more) + 1) * MORE_COL : 0)) / 2
  const base = y - PLANET_Y + NAME_Y
  return { name: short, y: base, rect: { x0: x - half, x1: x + half, y0: base - 11, y1: base + 3 } }
}

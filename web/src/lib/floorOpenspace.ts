import { MAX_PER_ZONE, OUTSIDE, type SceneAgent, type SceneZone } from './floorScene'
import { FIGURE_SCALE, type Point } from './floorFigures'
import { hashId } from './orbits'
import { SEAT, SPREAD, TAG_LINE, deskParts, stableZones, type Occupant, type Part, type PlacePlan, type Places, type Row, type Spot } from './floorTower'

/**
 * Open-space vu de haut : un îlot de six postes par grande zone, en grille (2 à 4 par rangée selon la largeur), dans un
 * ordre stable (par nom de projet, « hors projet » en dernier), tous de la même taille ; le coin café en bas à droite.
 * Un îlot est à peine plus large que la plus longue bulle : deux rangées de trois postes, parcourues en serpentin (deux
 * places voisines sont toujours côte à côte). Les agents au repos quittent leur îlot pour un siège du café. Les étiquettes
 * « rôle · modèle » sont sous les meubles, une ligne par colonne ; tout ce qu'un îlot dessine reste dans l'îlot.
 */

const S = FIGURE_SCALE

export interface Box { x: number; y: number; w: number; h: number }
export interface Island extends Box { id: string }
/** La salle : ses îlots, le café, et sa taille (unités du viewBox). */
export interface OpenRoom { islands: Island[]; cafe: Box; w: number; h: number }

/**
 * Taille d'un îlot : la largeur de la plus longue bulle (40 caractères) et ses marges ; la plus petite hauteur qui tient
 * les bulles les plus longues sur un îlot plein (voir les tests).
 */
export const ISLAND_W = 284
export const ISLAND_H = 394
/** Allée entre deux îlots ; marge de la salle. */
const GAP = 12
const PAD = 8
/** Bandeau du nom en haut d'un îlot. */
export const ISLAND_HEAD = 30

/** Teinte d'un projet (bord de son îlot, liseré de ses agents au café) : stable, d'après son identifiant ; « hors projet » : atténuée. */
export const ZONE_TONES = ['--c', '--c2', '--ok', '--node'] as const
export const zoneTone = (id: string): string => (id === OUTSIDE ? '--muted' : ZONE_TONES[hashId(id) % ZONE_TONES.length])

/** Îlots par rangée pour une salle de largeur `w` : autant qu'il en tient, de 2 à 4. */
export function openCols(w: number): number {
  return Math.max(2, Math.min(4, Math.floor((w - 2 * PAD + GAP) / (ISLAND_W + GAP))))
}

/**
 * Îlots des grandes zones en grille, rangée par rangée, dans l'ordre stable ; le café, moins haut qu'un îlot, est en bas à
 * droite : dans la dernière case de la dernière rangée si elle est libre, sinon sur une rangée à lui, de sa seule hauteur.
 * Il ne croise jamais un îlot. La salle mesure au moins `h` de haut (le café reste alors dans le coin) ; sa largeur est
 * celle de la grille, au plus `w` (à partir de deux îlots de large).
 */
export function layoutOpenspace(zones: SceneZone[], w: number, h: number): OpenRoom {
  const big = stableZones(zones.filter((z) => z.big))
  const cols = openCols(w)
  const rows = Math.ceil(big.length / cols)
  const roomW = 2 * PAD + cols * ISLAND_W + (cols - 1) * GAP
  const grid = rows * ISLAND_H + (rows - 1) * GAP
  const free = big.length % cols !== 0
  const needed = 2 * PAD + (rows === 0 ? CAFE_H : free ? grid : grid + GAP + CAFE_H)
  const roomH = Math.max(h, needed)
  const islands = big.map((z, i) => ({ id: z.id, x: PAD + (i % cols) * (ISLAND_W + GAP), y: PAD + Math.floor(i / cols) * (ISLAND_H + GAP), w: ISLAND_W, h: ISLAND_H }))
  return { islands, cafe: { x: roomW - PAD - CAFE_W, y: roomH - PAD - CAFE_H, w: CAFE_W, h: CAFE_H }, w: roomW, h: roomH }
}

// ─── Îlot ──────────────────────────────────────────────────────────────────────

/** Écart entre deux postes d'une rangée ; abscisse du premier. */
export const DESK_PITCH = 96
const DESK_X0 = 26
/** Sol de chaque rangée de postes, depuis le haut de l'îlot. */
const STRIP_BASE = [161, 342] as const
/** Postes par rangée. */
const PER_STRIP = MAX_PER_ZONE / 2
/**
 * Étiquette d'un sous-agent selon sa colonne : une ligne par colonne sous la rangée (haut de la ligne sous le sol), partant
 * vers la droite à gauche, centrée au milieu, vers la gauche à droite ; trois étiquettes d'une rangée ne se croisent jamais.
 */
const COL_TAG_LINE = [8, 22, 36] as const
const COL_TAG_SIDE = [1, 0, -1] as const

/** Places d'un îlot : six postes, les sessions réparties ; un agent au repos n'y a pas de place (il est au café). */
export const OPEN_PLAN: PlacePlan = { desks: MAX_PER_ZONE, spread: SPREAD, lounge: [] }

/**
 * Poste `place` d'un îlot : 0 à 2 dans la rangée du haut de gauche à droite, 3 à 5 dans celle du bas de droite à gauche
 * (serpentin). `base` : son sol (celui de sa rangée) ; `line` : le même, gardé pour les étiquettes ; `col` : sa colonne.
 */
export function deskSpot(island: Box, place: number): { spot: Spot; base: number; line: number; col: number } {
  const strip = place < PER_STRIP ? 0 : 1
  const col = strip === 0 ? place : 2 * PER_STRIP - 1 - place
  const line = island.y + STRIP_BASE[strip]
  return { spot: { x: island.x + DESK_X0 + col * DESK_PITCH, row: 0, place }, base: line, line, col }
}

/**
 * Agents d'un îlot à leur poste, ceux qui partent compris : assis (en fonction) ou debout devant (attend ta réponse).
 * L'étiquette d'un sous-agent descend sous les meubles, sur la ligne de sa colonne.
 */
export function islandAgents(agents: SceneAgent[], island: Box, places: Places): Occupant[] {
  return agents.flatMap((a) => {
    const seat = places.get(a.id)
    if (!seat || seat.sofa) return []
    const { spot, line, col } = deskSpot(island, seat.place)
    const pose = a.state === 'working' ? 'desk' : 'stand'
    const feet = { x: spot.x, y: line - (pose === 'desk' ? SEAT : 0) }
    return [{ id: a.id, kind: a.kind, feet, pose, row: 0 as Row, place: seat.place, tagSide: COL_TAG_SIDE[col], tagDrop: line + COL_TAG_LINE[col] - (feet.y + 6 * S) }]
  })
}

/** Mobilier d'un îlot : ses six postes. */
export function islandFurniture(island: Box): Part[] {
  return Array.from({ length: MAX_PER_ZONE }, (_, p) => deskSpot(island, p)).flatMap(({ spot, base }) => deskParts(spot, base))
}

/** Place libre à gauche et à droite des pieds en `x` (repère du personnage) : jusqu'aux bords de la case. */
export function boxRoom(x: number, box: Box): { left: number; right: number } {
  return { left: (x - box.x - 2) / S, right: (box.x + box.w - 2 - x) / S }
}

// ─── Café ──────────────────────────────────────────────────────────────────────

/** Taille du café : la largeur d'un îlot, deux rangées de tabourets. */
export const CAFE_W = ISLAND_W
export const CAFE_H = 274
/** Sièges du café : deux rangées de trois tabourets ; au-delà, « +N au repos ». */
export const CAFE_SEATS = 6
const CAFE_COLS = 3
const SEAT_PITCH = 71
const SEAT_X0 = (CAFE_W - (CAFE_COLS - 1) * SEAT_PITCH) / 2
const CAFE_ROW0 = 116
const CAFE_ROW_PITCH = 120
/** Places du café : rien que des sièges, pris dans l'ordre. */
export const CAFE_PLAN: PlacePlan = { desks: 0, spread: [], lounge: Array.from({ length: CAFE_SEATS }, (_, i) => i) }

/** Siège `seat` du café : x, sol de sa rangée, ligne de son étiquette (en alternance, pour que deux voisines ne se croisent pas). */
export function cafeSpot(cafe: Box, seat: number): { x: number; base: number; line: Row } {
  const col = seat % CAFE_COLS
  return { x: cafe.x + SEAT_X0 + col * SEAT_PITCH, base: cafe.y + CAFE_ROW0 + Math.floor(seat / CAFE_COLS) * CAFE_ROW_PITCH, line: col === 1 ? 1 : 0 }
}

/** Agents au repos assis au café (pose `sofa`), ceux qui partent compris ; sans siège, pas dessiné. */
export function cafeAgents(agents: SceneAgent[], cafe: Box, seats: Places): Occupant[] {
  return agents.flatMap((a) => {
    const seat = seats.get(a.id)
    if (!seat) return []
    const { x, base, line } = cafeSpot(cafe, seat.place)
    const feet = { x, y: base - SEAT }
    return [{ id: a.id, kind: a.kind, feet, pose: 'sofa' as const, row: line, place: seat.place, tagSide: 0 as const, tagDrop: base + TAG_LINE[line] - (feet.y + 6 * S) }]
  })
}

/** Machine à café du café : en haut à droite, sur son petit comptoir (sa vapeur monte au-dessus). */
export const cafeMachine = (cafe: Box): Box => ({ x: cafe.x + cafe.w - 46, y: cafe.y + 12, w: 18, h: 14 })

/** Mobilier du café : la machine et son comptoir (place -1), un tabouret par siège, une petite table entre deux sièges (-1). */
export function cafeFurniture(cafe: Box): Part[] {
  const part = (x: number, y: number, w: number, h: number, cls: string, place: number, rx?: number): Part => ({ x, y, w, h, cls, place, rx })
  const m = cafeMachine(cafe)
  const counter = [
    part(m.x - 16, m.y + m.h, 54, 4, 'floor-counter', -1, 1.5),
    part(m.x, m.y, m.w, m.h, 'floor-machine', -1, 2),
    part(m.x + m.w + 4, m.y + m.h - 6, 6, 6, 'floor-cup', -1, 1),
  ]
  const seats = Array.from({ length: CAFE_SEATS }, (_, i) => {
    const { x, base } = cafeSpot(cafe, i)
    return [part(x - 10, base - SEAT, 20, 4, 'floor-stool', i, 2), part(x - 1.5, base - SEAT + 4, 3, SEAT - 6, 'floor-desk-leg', i), part(x - 7, base - 2, 14, 2, 'floor-desk-leg', i, 1)]
  })
  const tables = Array.from({ length: CAFE_SEATS }, (_, i) => i)
    .filter((i) => i % CAFE_COLS < CAFE_COLS - 1)
    .map((i) => {
      const { x, base } = cafeSpot(cafe, i)
      const mid = x + SEAT_PITCH / 2
      return [part(mid - 12, base - 24, 24, 4, 'floor-table', -1, 2), part(mid - 1.5, base - 20, 3, 20, 'floor-desk-leg', -1), part(mid - 3, base - 29, 5, 5, 'floor-cup', -1, 1)]
    })
  return [...counter, ...seats.flat(), ...tables.flat()]
}

/** D'où part un sous-agent qui arrive : le pas de la porte du café, au sol de sa première rangée. */
export const cafeDoor = (cafe: Box): Point => ({ x: cafe.x + 12, y: cafe.y + CAFE_ROW0 })

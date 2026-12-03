/**
 * Géométrie des personnages de l'étage, commune aux trois rendus : mesures d'`AgentFigure`, boîtes (tête, bulle,
 * silhouette), décalage d'une bulle pour rester dans le cadre et levée des bulles qui se gênent en pose fixe.
 */

import { textCols } from './floorText'

/** Échelle des personnages dans les vues : lisibles à 900 px de large. */
export const FIGURE_SCALE = 1.2
/**
 * Mesures d'un personnage dans le repère d'`AgentFigure` (pieds en 0, y vers le bas) : demi-hauteur (son centre est sur
 * un anneau), demi-largeur et haut de la silhouette, centre et rayon de la tête, haut et hauteur de la bulle,
 * hauteur de chaque ligne de plus, bas de l'étiquette « rôle · modèle » d'un sous-agent ; un sous-agent est dessiné à `subScale`.
 */
export const FIGURE = { half: 17, halfWidth: 16, top: 44, headY: 29, headR: 6, bubbleTop: 62, bubbleH: 16, bubbleLine: 11, tagBottom: 17, subScale: 0.85 }
/** Largeur d'une colonne de texte : bulle (mono 9 px), étiquette (mono 8 px). */
const BUBBLE_CHAR = 5.5
const TAG_CHAR = 4.9
/** Retrait du texte dans sa bulle. */
export const BUBBLE_PAD = 6

/** Étiquette « rôle · modèle » : rôle court (`ROLE_MAX`), modèle court (`MODEL_MAX`), au plus `TAG_MAX` caractères en tout. */
export const ROLE_MAX = 12
export const MODEL_MAX = 8
export const TAG_MAX = ROLE_MAX + 3 + MODEL_MAX
/** L'étiquette part de près des pieds (de ce retrait) vers l'extérieur. */
export const TAG_INSET = 8

/** Largeur dessinée d'un texte : imposée au rendu (`textLength`), quelle que soit la police de repli. */
export const bubbleTextWidth = (text: string) => textCols(text) * BUBBLE_CHAR
export const tagTextWidth = (text: string) => textCols(text) * TAG_CHAR
export const bubbleWidth = (text: string) => Math.round(bubbleTextWidth(text) + 2 * BUBBLE_PAD)
export const tagWidth = (text: string) => Math.round(tagTextWidth(text) + 4)

/**
 * Décalage horizontal d'un élément qui s'étend de `left` à gauche des pieds à `right` à droite, pour tenir dans la
 * place libre à gauche et à droite (repère du personnage) : le bord gauche d'abord, puis le droit.
 */
export function shiftSpan(left: number, right: number, room: { left: number; right: number } | undefined): number {
  return room ? Math.max(left - room.left, Math.min(0, room.right - right)) : 0
}
/** Même chose pour un élément de largeur `w` centré sur les pieds. */
export const shiftInto = (w: number, room: { left: number; right: number } | undefined) => shiftSpan(w / 2, w / 2, room)
/** Étendue d'une étiquette de largeur `w` : centrée (côté 0), ou partant des pieds vers la droite (1) ou la gauche (-1). */
export function tagSpan(w: number, side: -1 | 0 | 1 = 0): { left: number; right: number } {
  return side === 0 ? { left: w / 2, right: w / 2 } : side > 0 ? { left: TAG_INSET, right: w - TAG_INSET } : { left: w - TAG_INSET, right: TAG_INSET }
}

export interface Point { x: number; y: number }
export interface Rect { x0: number; y0: number; x1: number; y1: number }
export const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/**
 * Un personnage placé : ses pieds dans le repère de la scène (unités du viewBox), le côté de son étiquette, et de combien
 * son étiquette descend sous sa place habituelle (`tagDrop`, unités du viewBox ; elle quitte alors la silhouette).
 */
export interface Placed { id: string; kind: 'session' | 'subagent'; feet: Point; tagSide?: -1 | 0 | 1; tagDrop?: number }

const S = FIGURE_SCALE

/** Silhouette (cadre de sélection), étiquette d'un sous-agent comprise, sauf si elle est descendue plus bas. */
export function figureRect({ kind, feet, tagDrop }: Placed): Rect {
  const bottom = kind === 'subagent' && !tagDrop ? FIGURE.tagBottom : 6
  return { x0: feet.x - FIGURE.halfWidth * S, x1: feet.x + FIGURE.halfWidth * S, y0: feet.y - FIGURE.top * S, y1: feet.y + bottom * S }
}

/** Étiquette d'un sous-agent à sa largeur maximale (null pour une session), décalée pour tenir dans `room`. */
export function tagRect({ kind, feet, tagSide, tagDrop = 0 }: Placed, room?: { left: number; right: number }): Rect | null {
  if (kind !== 'subagent') return null
  const span = tagSpan(tagWidth('x'.repeat(TAG_MAX)), tagSide)
  const dx = shiftSpan(span.left, span.right, room)
  return { x0: feet.x + (dx - span.left) * S, x1: feet.x + (dx + span.right) * S, y0: feet.y + 6 * S + tagDrop, y1: feet.y + FIGURE.tagBottom * S + tagDrop }
}

/** Hauteur d'une bulle de `lines` lignes (repère du personnage) ; son bas ne bouge pas. */
export const bubbleHeight = (lines: number) => FIGURE.bubbleH + (lines - 1) * FIGURE.bubbleLine

/** Bulle de largeur `w`, décalée de `dx` et levée de `lift` (repère du personnage), sur `lines` lignes. */
export function bubbleRect({ feet }: Placed, w: number, dx: number, lift: number, lines = 1): Rect {
  const x0 = feet.x + (dx - w / 2) * S
  const y1 = feet.y - (FIGURE.bubbleTop - FIGURE.bubbleH + lift) * S
  return { x0, x1: x0 + w * S, y0: y1 - bubbleHeight(lines) * S, y1 }
}

/** Pas et plafond de la levée d'une bulle, pas de son glissement de côté (repère du personnage). */
const LIFT_STEP = 4
export const MAX_LIFT = 120
const SLIDE_STEP = 8

export interface BubbleSpot { dx: number; lift: number }

/**
 * Pose fixe : place de chaque bulle pour qu'aucune ne chevauche une autre bulle ni ne couvre un autre personnage
 * (silhouette, tête comprise, et étiquette). Les bulles sont posées de la plus basse à la plus haute ; chacune prend
 * la plus petite levée possible et, à levée égale, le plus petit glissement de côté qui reste dans `room`
 * (la pointe reste au plus près de la tête). Au-delà de `MAX_LIFT`, la bulle reste à `MAX_LIFT`, au milieu.
 * `obstacles` : d'autres boîtes à ne pas couvrir non plus (le mobilier).
 */
export function placeBubbles(
  figures: Placed[],
  bubbles: Map<string, { w: number; room?: { left: number; right: number } }>,
  obstacles: Rect[] = [],
): Map<string, BubbleSpot> {
  const bodies = figures.map((f) => ({ id: f.id, rects: [figureRect(f), tagRect(f)].filter((r): r is Rect => r !== null) }))
  const order = figures.filter((f) => bubbles.has(f.id)).sort((a, b) => b.feet.y - a.feet.y || (a.id < b.id ? -1 : 1))
  const done: Rect[] = []
  const spots = new Map<string, BubbleSpot>()
  for (const f of order) {
    const { w, room } = bubbles.get(f.id)!
    const base = shiftInto(w, room)
    // Glissements permis : la bulle reste dans le cadre et couvre encore l'aplomb de la tête (pointe dans la bulle).
    const lo = Math.max(room ? w / 2 - room.left : -Infinity, -w / 2 + 8)
    const hi = Math.min(room ? room.right - w / 2 : Infinity, w / 2 - 8)
    const slides = [base]
    for (let d = SLIDE_STEP; d <= w; d += SLIDE_STEP) slides.push(base - d, base + d)
    const allowed = slides.filter((dx) => dx === base || (dx >= lo && dx <= hi))
    const clear = (r: Rect) =>
      !done.some((d) => overlaps(r, d)) && !obstacles.some((o) => overlaps(r, o)) && !bodies.some((b) => b.id !== f.id && b.rects.some((x) => overlaps(r, x)))
    let spot: BubbleSpot = { dx: base, lift: MAX_LIFT }
    search: for (let lift = 0; lift <= MAX_LIFT; lift += LIFT_STEP)
      for (const dx of allowed)
        if (clear(bubbleRect(f, w, dx, lift))) {
          spot = { dx, lift }
          break search
        }
    spots.set(f.id, spot)
    done.push(bubbleRect(f, w, spot.dx, spot.lift))
  }
  return spots
}

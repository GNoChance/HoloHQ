import type { Tier } from '../../../shared/types'

/** Rectangle écran, en px : coin haut-gauche, largeur, hauteur. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface LabelBox {
  id: string
  /** Plus petit = plus prioritaire (voir `labelRank`). */
  rank: number
  box: Box
  /** Toujours affichée, et placée avant les zones réservées. */
  pinned?: boolean
}

const TIER_RANK: Record<Tier, number> = { actif: 1, recent: 2, veille: 3 }

/** Priorité d'une étiquette : chaud, puis actif, récent, veille ; à niveau égal, devant le globe avant derrière. */
export function labelRank(tier: Tier, hot: boolean, far: boolean): number {
  return (hot ? 0 : TIER_RANK[tier]) * 2 + (far ? 1 : 0)
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * Place les étiquettes de la plus prioritaire à la moins prioritaire (ordre d'entrée à rang égal) et renvoie
 * les ids de celles qui chevauchent une étiquette déjà placée ou une zone réservée. Une étiquette masquée
 * n'est pas placée : elle ne gêne pas les suivantes.
 */
export function maskOverlaps(labels: LabelBox[], reserved: Box[]): Set<string> {
  const order = labels.map((l, i) => ({ l, i })).sort((a, b) => Number(!!b.l.pinned) - Number(!!a.l.pinned) || a.l.rank - b.l.rank || a.i - b.i)
  const pinned = order.filter(({ l }) => l.pinned).map(({ l }) => l.box)
  const placed: Box[] = [...pinned, ...reserved]
  const masked = new Set<string>()
  for (const { l } of order) {
    if (l.pinned) continue
    if (placed.some((b) => overlaps(l.box, b))) masked.add(l.id)
    else placed.push(l.box)
  }
  return masked
}

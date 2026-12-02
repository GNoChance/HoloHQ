import type { HomeProject, Tier } from '../../../shared/types'

/** FNV-1a 32 bits, non signé. */
export function hashId(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

const OFFSET: Record<Tier, number> = { actif: 0, recent: Math.PI / 3, veille: Math.PI / 6 }

/** Répartit régulièrement les projets de chaque niveau ; l'angle ne dépend pas de l'ordre d'entrée. */
export function layoutOrbits<T extends { id: string; tier: Tier }>(projects: T[]): { id: string; tier: Tier; angle: number }[] {
  const angles = new Map<string, number>()
  for (const tier of ['actif', 'recent', 'veille'] as Tier[]) {
    const group = projects.filter((p) => p.tier === tier).sort((a, b) => hashId(a.id) - hashId(b.id) || (a.id < b.id ? -1 : 1))
    group.forEach((p, i) => angles.set(p.id, OFFSET[tier] + (i * 2 * Math.PI) / group.length))
  }
  return projects.map((p) => ({ id: p.id, tier: p.tier, angle: angles.get(p.id)! }))
}

/** Projet « chaud » : la dernière activité la plus récente ; null si aucun projet n'a d'activité. */
export function hottestId(projects: HomeProject[]): string | null {
  let best: { id: string; t: number } | null = null
  for (const p of projects) {
    if (!p.lastActivity) continue
    const t = new Date(p.lastActivity).getTime()
    if (!best || t > best.t) best = { id: p.id, t }
  }
  return best?.id ?? null
}

import type { GitStatus, Tier } from '../../../shared/types'
import { tierOf } from '../../../shared/tiers'

export function groupProjects<T extends { git: GitStatus | { error: string } }>(projects: T[], now: Date): Record<Tier, T[]> {
  const groups: Record<Tier, T[]> = { actif: [], recent: [], veille: [] }
  for (const p of projects) {
    const last = 'error' in p.git ? null : (p.git.lastCommit?.date ?? null)
    groups[tierOf(last, now)].push(p)
  }
  return groups
}

/** « En veille » est replié par défaut, mais reste ouvert tant que le projet sélectionné s'y trouve. */
export function isVeilleOpen<T extends { id: string }>(expanded: boolean, selected: string | null, veille: T[]): boolean {
  return expanded || (selected !== null && veille.some((p) => p.id === selected))
}

import type { Milestone } from '../../shared/types.js'

/** Jalon courant : échéance la plus proche ; sinon le plus récemment créé. */
export function pickCurrentSprint(milestones: Milestone[]): Milestone | null {
  if (milestones.length === 0) return null
  const dated = milestones.filter((m) => m.dueOn)
  if (dated.length > 0) return [...dated].sort((a, b) => Date.parse(a.dueOn!) - Date.parse(b.dueOn!))[0]
  return [...milestones].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]
}

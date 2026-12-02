import type { Tier } from './types.js'

export const TIER_DAYS = { actif: 7, recent: 30 } as const

const DAY_MS = 86_400_000

export function tierOf(lastActivity: string | null, now: Date): Tier {
  if (!lastActivity) return 'veille'
  const t = Date.parse(lastActivity)
  if (Number.isNaN(t)) return 'veille'
  const age = now.getTime() - t
  if (age <= TIER_DAYS.actif * DAY_MS) return 'actif'
  if (age <= TIER_DAYS.recent * DAY_MS) return 'recent'
  return 'veille'
}

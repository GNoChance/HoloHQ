import type { Impact, Lang } from './types.js'

export interface LabelSet { lang: Lang; idea: string; themePrefix: string; impact: Record<Impact, string>; journalTitle: string }

export const LABEL_SETS: Record<Lang, LabelSet> = {
  fr: {
    lang: 'fr',
    idea: 'idée',
    themePrefix: 'thème:',
    impact: { high: 'impact:fort', medium: 'impact:moyen', low: 'impact:faible' },
    journalTitle: '📓 Journal des sessions',
  },
  en: {
    lang: 'en',
    idea: 'idea',
    themePrefix: 'theme:',
    impact: { high: 'impact:high', medium: 'impact:medium', low: 'impact:low' },
    journalTitle: '📓 Session log',
  },
}

const matches = (set: LabelSet, name: string): boolean =>
  name === set.idea || name.startsWith(set.themePrefix) || Object.values(set.impact).includes(name)

/** Jeu de labels utilisé par un dépôt ; le français l'emporte si les deux sont présents. */
export function detectLabelSet(names: string[]): Lang | null {
  const lower = names.map((n) => n.toLowerCase())
  for (const lang of ['fr', 'en'] as const) {
    if (lower.some((n) => matches(LABEL_SETS[lang], n))) return lang
  }
  return null
}

/** Lit un label `impact:*` français ou anglais. */
export function parseImpact(label: string): Impact | null {
  const l = label.trim().toLowerCase()
  for (const set of Object.values(LABEL_SETS)) {
    for (const k of ['high', 'medium', 'low'] as const) if (set.impact[k] === l) return k
  }
  return null
}

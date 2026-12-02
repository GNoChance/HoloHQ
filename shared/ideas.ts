import { parseImpact } from './labels.js'
import type { Effort, Idea, Impact, IssueRef, Quadrant } from './types.js'

/** Thème vide : « sans thème », distinct d'un thème nommé « Divers ». Le libellé affiché vient de ideas.noTheme. */
export const NO_THEME = ''

const labelValue = (labels: string[], prefix: string): string | null => {
  const l = labels.find((x) => x.toLowerCase().startsWith(prefix))
  return l ? l.slice(prefix.length).trim() : null
}

export function classifyIdea(issue: IssueRef): Idea {
  const theme = labelValue(issue.labels, 'thème:') || labelValue(issue.labels, 'theme:') || NO_THEME
  const e = labelValue(issue.labels, 'effort:')
  const impactLabel = issue.labels.find((x) => parseImpact(x))
  const effort: Effort | null = e === 'S' || e === 'M' || e === 'L' ? e : null
  const impact: Impact | null = impactLabel ? parseImpact(impactLabel) : null
  let quadrant: Quadrant = 'a-classer'
  if (impact && effort) {
    // Impact high/medium = haut, low = bas ; effort S = gauche, M/L = droite.
    const high = impact !== 'low'
    const left = effort === 'S'
    quadrant = high ? (left ? 'tout-de-suite' : 'gros-chantiers') : left ? 'bonus' : 'a-oublier'
  }
  return { ...issue, theme, effort, impact, quadrant }
}

export function groupMindMap(ideas: Idea[]): Array<{ theme: string; ideas: Idea[] }> {
  const map = new Map<string, Idea[]>()
  for (const idea of ideas) map.set(idea.theme, [...(map.get(idea.theme) ?? []), idea])
  return [...map.entries()]
    .map(([theme, list]) => ({ theme, ideas: list }))
    .sort((a, b) => {
      if (a.theme === NO_THEME) return 1
      if (b.theme === NO_THEME) return -1
      return b.ideas.length - a.ideas.length
    })
}

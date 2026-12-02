import { LABEL_SETS, detectLabelSet } from '../../shared/labels.js'
import type { LabelSet } from '../../shared/labels.js'
import type { Lang, RepoRef } from '../../shared/types.js'
import { cached, forgetCached } from '../cache.js'
import type { Run } from '../exec.js'
import { GhError } from './gh.js'

export interface LabelDef { name: string; color: string; description: string }

/** Même limite pour détecter le jeu et pour lister avant création : les deux voient les mêmes labels. */
export const LABEL_LIST_LIMIT = 1000

export const THEME_COLOR = '64748b'

const slug = (r: RepoRef): string => `${r.owner}/${r.name}`
const setKey = (r: RepoRef): string => `labelset:${slug(r)}`.toLowerCase()

const DESCRIPTIONS: Record<Lang, { idea: string; bug: string; effort: [string, string, string]; impact: [string, string, string]; journal: string; theme: string }> = {
  fr: { idea: 'Idée à trier', bug: 'Quelque chose ne marche pas', effort: ['Effort : petit', 'Effort : moyen', 'Effort : gros'], impact: ['Impact fort', 'Impact moyen', 'Impact faible'], journal: 'Journal des sessions', theme: 'Thème' },
  en: { idea: 'Idea to triage', bug: "Something isn't working", effort: ['Effort: small', 'Effort: medium', 'Effort: large'], impact: ['High impact', 'Medium impact', 'Low impact'], journal: 'Session log', theme: 'Theme' },
}

export function standardLabels(set: LabelSet): LabelDef[] {
  const d = DESCRIPTIONS[set.lang]
  return [
    { name: set.idea, color: 'a78bfa', description: d.idea },
    { name: 'bug', color: 'd73a4a', description: d.bug },
    { name: 'effort:S', color: '22c55e', description: d.effort[0] },
    { name: 'effort:M', color: 'eab308', description: d.effort[1] },
    { name: 'effort:L', color: 'ef4444', description: d.effort[2] },
    { name: set.impact.high, color: '7c3aed', description: d.impact[0] },
    { name: set.impact.medium, color: 'a855f7', description: d.impact[1] },
    { name: set.impact.low, color: 'c4b5fd', description: d.impact[2] },
    { name: 'journal', color: '0ea5e9', description: d.journal },
  ]
}

function defFor(set: LabelSet, name: string): LabelDef {
  const std = standardLabels(set).find((l) => l.name === name)
  if (std) return std
  if (name.startsWith(set.themePrefix)) return { name, color: THEME_COLOR, description: DESCRIPTIONS[set.lang].theme }
  return { name, color: THEME_COLOR, description: '' }
}

async function listLabelNames(run: Run, repo: RepoRef): Promise<string[]> {
  const list = await run('gh', ['label', 'list', '-R', slug(repo), '--json', 'name', '--limit', String(LABEL_LIST_LIMIT)])
  if (list.code !== 0) throw new GhError(list.stderr.trim() || 'gh label list failed', list.code)
  return (JSON.parse(list.stdout) as Array<{ name: string }>).map((l) => l.name)
}

/** Jeu de labels du dépôt (français prioritaire si les deux), sinon `fallback`. Mis en cache 60 s. */
export function repoLabelSet(run: Run, repo: RepoRef, fallback: Lang): Promise<LabelSet> {
  return cached(setKey(repo), 60_000, () => new Date(), async () => LABEL_SETS[detectLabelSet(await listLabelNames(run, repo)) ?? fallback])
}

/** Crée les labels manquants ; ne modifie ni ne supprime jamais un label existant. */
export async function ensureLabels(run: Run, repo: RepoRef, set: LabelSet, names: string[]): Promise<void> {
  const existing = new Set((await listLabelNames(run, repo)).map((n) => n.toLowerCase()))
  let created = false
  try {
    for (const name of [...new Set(names)]) {
      if (existing.has(name.toLowerCase())) continue
      const d = defFor(set, name)
      const r = await run('gh', ['label', 'create', d.name, '-R', slug(repo), '--color', d.color, '--description', d.description])
      if (r.code !== 0) throw new GhError(r.stderr.trim() || `creating label ${name} failed`, r.code)
      created = true
    }
  } finally {
    // Le dépôt a maintenant des labels : le jeu détecté avant (ou son repli) n'est plus valable.
    if (created) forgetCached(setKey(repo))
  }
}

import type { GitStatus, HomeDeadline, HomeProject, HomeResume, HomeTodo, LocalProject, ProjectDetail } from '../../shared/types.js'
import { tierOf } from '../../shared/tiers.js'

export type LocalWithGit = LocalProject & { git: GitStatus | { error: string } }

const MAX_DETAILS = 8

const isHot = (p: HomeProject) => p.tier === 'actif' || p.tier === 'recent'

export function toHomeProjects(projects: LocalWithGit[], now: Date): HomeProject[] {
  const home = projects.map((p): HomeProject => {
    const git = 'error' in p.git ? null : p.git
    const lastActivity = git?.lastCommit?.date ?? null
    return {
      id: p.id,
      name: p.name,
      tier: tierOf(lastActivity, now),
      lastActivity,
      branch: git?.branch ?? null,
      dirty: git ? git.modified + git.untracked : 0,
      lastSubject: git?.lastCommit?.subject ?? null,
      openPrs: 0,
    }
  })
  return home.sort((a, b) => {
    if (a.lastActivity === b.lastActivity) return 0
    if (a.lastActivity === null) return 1
    if (b.lastActivity === null) return -1
    return Date.parse(b.lastActivity) - Date.parse(a.lastActivity)
  })
}

export function detailTargets(home: HomeProject[], hasRepo: (id: string) => boolean): string[] {
  const hot = home.filter(p => isHot(p) && hasRepo(p.id)).slice(0, MAX_DETAILS).map(p => p.id)
  if (hot.length > 0) return hot
  const first = home.find(p => hasRepo(p.id))
  return first ? [first.id] : []
}

/**
 * PR ouvertes de chaque projet, tirées de la même carte que les badges de la barre latérale
 * (dépôts de config.owner, hors forks et archivés). Absent de la carte, ou carte en échec : 0,
 * sans repli sur le détail, pour que l'accueil ne contredise jamais les badges.
 */
export function applyPrs(home: HomeProject[], repoKey: (id: string) => string | null, remotePrs: Map<string, number> | null): HomeProject[] {
  return home.map(p => {
    const key = repoKey(p.id)
    return { ...p, openPrs: (key !== null && remotePrs?.get(key)) || 0 }
  })
}

export function pickResume(home: HomeProject[], details: Map<string, ProjectDetail>): HomeResume | null {
  for (const p of home) {
    const detail = details.get(p.id)
    if (!detail) continue
    const last = detail.journal?.sessions[0] ?? null
    return { projectId: p.id, name: p.name, fait: last?.fait ?? null, prochaine: last?.prochaine ?? null, lastSubject: p.lastSubject, hasJournal: last != null }
  }
  return null
}

export function buildDeadlines(home: HomeProject[], details: Map<string, ProjectDetail>): HomeDeadline[] {
  const out: HomeDeadline[] = []
  for (const p of home) {
    if (!isHot(p)) continue
    const sprint = details.get(p.id)?.sprint
    if (!sprint) continue
    out.push({ projectId: p.id, name: p.name, title: sprint.title, dueOn: sprint.dueOn, closed: sprint.closed, total: sprint.open + sprint.closed })
  }
  return out.sort((a, b) => {
    if (a.dueOn !== b.dueOn) {
      if (a.dueOn === null) return 1
      if (b.dueOn === null) return -1
      return a.dueOn < b.dueOn ? -1 : 1
    }
    return a.name.localeCompare(b.name)
  })
}

export function buildTodo(home: HomeProject[], details: Map<string, ProjectDetail>): HomeTodo[] {
  const todo = (p: HomeProject, kind: HomeTodo['kind'], count: number): HomeTodo => ({ projectId: p.id, name: p.name, kind, count })
  return [
    ...home.filter(p => isHot(p) && p.openPrs > 0).map(p => todo(p, 'prs', p.openPrs)),
    ...home.filter(p => p.dirty > 0).map(p => todo(p, 'dirty', p.dirty)),
    ...home.filter(p => p.tier === 'actif' && details.get(p.id)?.journal === null).map(p => todo(p, 'journal', 1)),
  ]
}

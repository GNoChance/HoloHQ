import { comparable } from '../claude/history.js'

/** Dossier d'un projet ou d'un de ses worktrees. */
export interface ProjectRoot { projectId: string; path: string }

interface Prepared { projectId: string; key: string }

/** Racine la plus longue qui est `p` ou un de ses parents (séparateur ajouté : `proj` n'englobe pas `proj-2`). */
function owner(p: string, roots: Prepared[], platform: NodeJS.Platform): string | null {
  // Git Bash écrit `/c/dossier` pour `C:\dossier`.
  const key = comparable(platform === 'win32' ? p.replace(/^\/([A-Za-z])(?=\/|$)/, '$1:') : p, platform)
  let best: Prepared | null = null
  for (const r of roots) {
    const hit = key === r.key || key.startsWith(r.key.endsWith('/') || r.key.endsWith('\\') ? r.key : r.key + (platform === 'win32' ? '\\' : '/'))
    if (hit && (!best || r.key.length > best.key.length)) best = r
  }
  return best?.projectId ?? null
}

/**
 * Projet d'un agent d'après ses propres preuves : son dossier de travail, sinon le vote de ses outils récents (`paths`, du
 * plus récent au plus ancien : l'égalité va au plus récent). Un outil vote une fois par projet qu'il cite ; un chemin hors
 * de tout projet ne compte pas. Aucune preuve : null.
 */
export function attribute(agent: { cwd: string | null; paths: string[][] }, roots: ProjectRoot[], platform: NodeJS.Platform): string | null {
  const prepared = roots.map((r) => ({ projectId: r.projectId, key: comparable(r.path, platform) }))
  if (agent.cwd) {
    const hit = owner(agent.cwd, prepared, platform)
    if (hit) return hit
  }
  return majority(agent.paths.flatMap((cited) => [...new Set(cited.map((p) => owner(p, prepared, platform)))]))
}

/** Valeur la plus fréquente (les null ne comptent pas) ; à égalité, la première rencontrée. */
function majority(votes: (string | null)[]): string | null {
  const count = new Map<string, number>()
  for (const v of votes) if (v) count.set(v, (count.get(v) ?? 0) + 1)
  let best: string | null = null
  for (const [id, n] of count) if (best === null || n > count.get(best)!) best = id
  return best
}

/** Dernier projet trouvé par agent ; `own` : d'après ses propres preuves, sinon d'après ses sous-agents. */
export type Remembered = Map<string, { projectId: string; own: boolean }>

/**
 * Projet de chaque agent, dans cet ordre : ses propres preuves ; le dernier projet qu'elles ont donné ; pour une session, le
 * projet majoritaire de ses sous-agents (d'après leurs preuves à eux) ; pour un sous-agent, le projet de sa session.
 * `memory` est mise à jour et ne garde que les agents présents : un agent ne change de projet que sur une nouvelle preuve.
 */
export function attributeAll(
  agents: { id: string; parentId: string | null; updatedAt: string; cwd: string | null; paths: string[][] }[],
  roots: ProjectRoot[],
  platform: NodeJS.Platform,
  memory: Remembered,
): Map<string, string | null> {
  const present = new Set(agents.map((a) => a.id))
  for (const id of memory.keys()) if (!present.has(id)) memory.delete(id)
  for (const a of agents) {
    const projectId = attribute(a, roots, platform)
    if (projectId) memory.set(a.id, { projectId, own: true })
  }
  const proven = (id: string) => (memory.get(id)?.own ? memory.get(id)!.projectId : null)
  for (const a of agents) {
    if (a.parentId !== null || proven(a.id)) continue
    const children = agents.filter((c) => c.parentId === a.id).sort((x, y) => Date.parse(y.updatedAt) - Date.parse(x.updatedAt))
    const projectId = majority(children.map((c) => proven(c.id)))
    if (projectId) memory.set(a.id, { projectId, own: false })
  }
  const known = (id: string | null) => (id === null ? null : (memory.get(id)?.projectId ?? null))
  return new Map(agents.map((a) => [a.id, known(a.id) ?? known(a.parentId)]))
}

/** Chemins des lignes `worktree <path>` de `git worktree list --porcelain`. */
export function parseWorktrees(porcelain: string): string[] {
  return porcelain
    .split(/\r?\n/)
    .filter((l) => l.startsWith('worktree '))
    .map((l) => l.slice('worktree '.length).trim())
    .filter(Boolean)
}

import type { Hono } from 'hono'
import { errorBody } from '../../shared/errors.js'
import type { CommitRef, GitStatus, LocalProject } from '../../shared/types.js'
import type { Deps } from '../app.js'
import { gitStatus } from '../git/status.js'
import { scanProjects } from '../projects/scan.js'

let known: LocalProject[] = []

/** Retrouve un projet détecté par son id (liste du dernier scan). */
export function findProject(id: string): LocalProject | undefined {
  return known.find((p) => p.id === id)
}

/** Enregistre (ou met à jour) un projet dans la liste connue après une action. */
export function remember(project: LocalProject): void {
  const i = known.findIndex((p) => p.id === project.id)
  if (i >= 0) known[i] = project
  else known.push(project)
}

/** Oublie la liste connue (dossiers changés) : le prochain getProject rescanne. */
export function forgetKnown(): void {
  known = []
}

/** Comme findProject, mais rescanne si la liste est vide ou l'id inconnu. */
export async function getProject(id: string, deps: Deps): Promise<LocalProject | undefined> {
  let p = findProject(id)
  if (p) return p
  known = await scanProjects(deps)
  p = findProject(id)
  return p
}

/** Hash complets des commits sur aucune branche distante ; null si le dépôt n'a pas de remote (ou si git échoue). */
async function unpushedHashes(path: string, deps: Deps): Promise<string[] | null> {
  const remote = await deps.run('git', ['-C', path, 'remote'])
  if (remote.code !== 0 || !remote.stdout.trim()) return null
  const r = await deps.run('git', ['-C', path, 'rev-list', '--max-count=8', 'HEAD', '--not', '--remotes'])
  if (r.code !== 0) return null
  return r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
}

export type ProjectWithGit = LocalProject & { git: GitStatus | { error: string } }

export function register(app: Hono, deps: Deps): void {
  app.get('/api/projects', async (c) => {
    const projects = await scanProjects(deps)
    known = projects
    const out: ProjectWithGit[] = await Promise.all(
      projects.map(async (p) => {
        try {
          return { ...p, git: await gitStatus(p.path, deps.run) }
        } catch (e) {
          return { ...p, git: { error: e instanceof Error ? e.message : String(e) } }
        }
      }),
    )
    const when = (p: ProjectWithGit): number =>
      'lastCommit' in p.git && p.git.lastCommit ? Date.parse(p.git.lastCommit.date) : -Infinity
    out.sort((a, b) => when(b) - when(a))
    return c.json(out)
  })

  app.get('/api/projects/:id/commits', async (c) => {
    const p = await getProject(c.req.param('id'), deps)
    if (!p) return c.json(errorBody('unknownProject'), 404)
    const r = await deps.run('git', ['-C', p.path, 'log', '-8', '--format=%h%x1f%cI%x1f%s'])
    if (r.code !== 0) return c.json([])
    const commits = r.stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => {
        const [hash, date, subject] = l.split('\x1f')
        return { hash, date, subject: subject ?? '' }
      })
      .filter((x) => x.hash && x.date)
    const unpushed = await unpushedHashes(p.path, deps)
    const out: CommitRef[] = commits.map((x) => ({ ...x, unpushed: unpushed === null ? null : unpushed.some((h) => h.startsWith(x.hash)) }))
    return c.json(out)
  })
}

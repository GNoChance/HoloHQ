import type { Hono } from 'hono'
import type { HomeData, ProjectDetail, RemoteRepo } from '../../shared/types.js'
import type { Deps } from '../app.js'
import { cached } from '../cache.js'
import { applyPrs, buildDeadlines, buildTodo, detailTargets, pickResume, toHomeProjects, type LocalWithGit } from '../domain/home.js'
import { gitStatus } from '../git/status.js'
import { fetchProjectDetail } from '../github/project.js'
import { listRemoteRepos } from '../github/repos.js'
import { scanProjects } from '../projects/scan.js'
import { remember } from './projects.js'

export function register(app: Hono, deps: Deps): void {
  app.get('/api/home', async (c) => {
    const projects = await scanProjects(deps)
    projects.forEach(remember)
    const locals: LocalWithGit[] = await Promise.all(
      projects.map(async (p) => {
        try {
          return { ...p, git: await gitStatus(p.path, deps.run) }
        } catch (e) {
          return { ...p, git: { error: e instanceof Error ? e.message : String(e) } }
        }
      }),
    )
    const byId = new Map(projects.map((p) => [p.id, p]))
    const repoOf = (id: string) => byId.get(id)?.repo ?? null
    const repoKey = (id: string): string | null => {
      const r = repoOf(id)
      return r ? `${r.owner}/${r.name}`.toLowerCase() : null
    }

    const base = toHomeProjects(locals, deps.now())
    const owner = deps.config.owner
    let ghErr = false

    // Sans compte détecté, pas de liste de dépôts : l'accueil reste sur les données locales.
    const remotesP: Promise<RemoteRepo[] | null> = owner
      ? cached(`remotes:${owner}`, 60_000, deps.now, () => listRemoteRepos(deps.run, owner)).catch(() => {
          ghErr = true
          return null
        })
      : Promise.resolve(null)
    const targets = detailTargets(base, (id) => repoOf(id) !== null)
    const detailsP = Promise.allSettled(
      targets.map((id) => {
        const repo = repoOf(id)!
        return cached(`detail:${repo.owner}/${repo.name}`.toLowerCase(), 60_000, deps.now, () => fetchProjectDetail(deps.run, repo))
      }),
    )
    const [remotes, settled] = await Promise.all([remotesP, detailsP])

    const details = new Map<string, ProjectDetail>()
    settled.forEach((s, i) => {
      if (s.status === 'fulfilled') details.set(targets[i], s.value)
      else ghErr = true
    })
    // Même filtre que /api/remotes (sans all=1), source des badges « N PR » de la barre latérale.
    const remotePrs = remotes
      ? new Map(remotes.filter((r) => !r.isFork && !r.isArchived).map((r) => [`${r.owner}/${r.name}`.toLowerCase(), r.openPrs]))
      : null

    const home = applyPrs(base, repoKey, remotePrs)
    const out: HomeData = {
      generatedAt: deps.now().toISOString(),
      projects: home,
      resume: pickResume(home, details),
      deadlines: buildDeadlines(home, details),
      todo: buildTodo(home, details),
      github: ghErr ? 'erreur' : 'ok',
    }
    return c.json(out)
  })
}

import type { Hono } from 'hono'
import { tierOf } from '../../shared/tiers.js'
import type { FloorAgent, FloorData, FloorProject } from '../../shared/types.js'
import type { Deps } from '../app.js'
import { cached } from '../cache.js'
import type { FloorRead } from '../claude/floor.js'
import type { Run } from '../exec.js'
import { attributeAll, parseWorktrees, type ProjectRoot, type Remembered } from '../floor/attribute.js'
import { scanProjects } from '../projects/scan.js'

/** Projets, dates et worktrees ne sont relus qu'à cet intervalle : la page interroge la route toutes les 3 s. */
const PROJECTS_MS = 5 * 60_000

type Known = Omit<FloorProject, 'tier'>

/** `git` sans verrou facultatif : une lecture ne fait jamais échouer le `git add` d'un agent dans le même dépôt. */
const unlocked = (run: Run): Run => (cmd, args, opts) =>
  run(cmd, cmd === 'git' && args[0] === '-C' ? ['-C', args[1], '--no-optional-locks', ...args.slice(2)] : args, opts)

/** Sortie d'une commande git ; null si elle échoue. */
async function output(run: Run, path: string, args: string[]): Promise<string | null> {
  try {
    const r = await run('git', ['-C', path, ...args])
    return r.code === 0 ? r.stdout : null
  } catch {
    return null
  }
}

/** Projets du scan (date du dernier commit) et leurs racines : chaque clone du dépôt et ses worktrees. */
function projectsOf(deps: Deps): Promise<{ projects: Known[]; roots: ProjectRoot[] }> {
  return cached('floor:projects', PROJECTS_MS, deps.now, async () => {
    const run = unlocked(deps.run)
    const found = await Promise.all(
      (await scanProjects({ ...deps, run })).map(async (p) => {
        const clones = [p.path, ...p.duplicates]
        const [date, ...worktrees] = await Promise.all([
          output(run, p.path, ['log', '-1', '--format=%cI']),
          ...clones.map((path) => output(run, path, ['worktree', 'list', '--porcelain'])),
        ])
        const paths = [...clones, ...worktrees.flatMap((w) => (w ? parseWorktrees(w) : []))]
        return {
          project: { id: p.id, name: p.name, lastActivity: date?.trim() || null },
          roots: paths.map((path) => ({ projectId: p.id, path })),
        }
      }),
    )
    return { projects: found.map((f) => f.project), roots: found.flatMap((f) => f.roots) }
  })
}

export function register(app: Hono, deps: Deps): void {
  // Dernier projet de chaque agent présent : il n'en change que sur une nouvelle preuve.
  const remembered: Remembered = new Map()
  app.get('/api/floor', async (c) => {
    const platform = deps.launchHost?.platform ?? process.platform
    let read: FloorRead = { readable: true, agents: [] }
    if (deps.floor) {
      try {
        read = await deps.floor()
      } catch {
        read = { readable: false }
      }
    }
    let known: Known[] = []
    let roots: ProjectRoot[] = []
    try {
      ;({ projects: known, roots } = await projectsOf(deps))
    } catch {
      // Sans projets, les agents restent affichés, hors projet.
    }
    const now = deps.now()
    let agents: FloorAgent[] = []
    if (read.readable) {
      const projectOf = attributeAll(read.agents, roots, platform, remembered)
      // Dossier de travail et chemins cités ne quittent jamais le serveur.
      agents = read.agents.map(({ cwd: _cwd, paths: _paths, ...a }) => ({ ...a, projectId: projectOf.get(a.id) ?? null }))
    }
    const data: FloorData = {
      generatedAt: now.toISOString(),
      readable: read.readable,
      // Même règle que l'accueil : le rang vient de l'âge du dernier commit.
      projects: known.map((p) => ({ ...p, tier: tierOf(p.lastActivity, now) })),
      agents,
    }
    return c.json(data)
  })
}

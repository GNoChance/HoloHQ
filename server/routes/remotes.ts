import type { Hono } from 'hono'
import { errorBody } from '../../shared/errors.js'
import type { RemoteRepo } from '../../shared/types.js'
import type { Deps } from '../app.js'
import { cached } from '../cache.js'
import { listRemoteRepos } from '../github/repos.js'
import { scanProjects } from '../projects/scan.js'

export function register(app: Hono, deps: Deps): void {
  app.get('/api/remotes', async (c) => {
    try {
      const all = c.req.query('all') === '1'
      const owner = deps.config.owner
      if (!owner) return c.json([])
      const [repos, locals] = await Promise.all([
        cached(`remotes:${owner}`, 60_000, deps.now, () => listRemoteRepos(deps.run, owner)),
        scanProjects(deps),
      ])
      const byRepo = new Map<string, string>()
      for (const p of locals) if (p.repo) byRepo.set(`${p.repo.owner}/${p.repo.name}`.toLowerCase(), p.path)
      const out: RemoteRepo[] = repos
        .filter((r) => all || (!r.isFork && !r.isArchived))
        .map((r) => ({ ...r, localPath: byRepo.get(`${r.owner}/${r.name}`.toLowerCase()) ?? null }))
        .sort((a, b) => Date.parse(b.pushedAt) - Date.parse(a.pushedAt))
      return c.json(out)
    } catch (e) {
      return c.json(errorBody('github', { detail: e instanceof Error ? e.message : String(e) }), 502)
    }
  })
}

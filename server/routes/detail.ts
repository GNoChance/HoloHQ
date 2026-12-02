import type { Hono } from 'hono'
import { errorBody } from '../../shared/errors.js'
import type { Deps } from '../app.js'
import { cached } from '../cache.js'
import { fetchProjectDetail } from '../github/project.js'
import { GhError } from '../github/gh.js'
import { getProject } from './projects.js'

export function register(app: Hono, deps: Deps): void {
  app.get('/api/projects/:id/detail', async (c) => {
    const project = await getProject(c.req.param('id'), deps)
    if (!project) return c.json(errorBody('unknownProject'), 404)
    const repo = project.repo
    if (!repo) return c.json({ detail: null, reason: 'pas-de-depot-github' })
    try {
      const detail = await cached(`detail:${repo.owner}/${repo.name}`.toLowerCase(), 60_000, deps.now, () => fetchProjectDetail(deps.run, repo))
      return c.json(detail)
    } catch (e) {
      if (e instanceof GhError) return c.json(errorBody('githubUnreachable'), 502)
      return c.json(errorBody('github', { detail: e instanceof Error ? e.message : String(e) }), 502)
    }
  })
}

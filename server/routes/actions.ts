import type { Context, Hono } from 'hono'
import { errorBody } from '../../shared/errors.js'
import type { LocalProject, NewProjectResult } from '../../shared/types.js'
import type { Deps } from '../app.js'
import { Conflict, cloneRepo } from '../actions/clone.js'
import { createNewProject, isValidNewProjectName } from '../actions/newProject.js'
import { publishProject } from '../actions/publish.js'
import { clearCaches } from '../cache.js'
import { GhError } from '../github/gh.js'
import { projectId } from '../projects/scan.js'
import { claudeLaunch, launchCtx } from '../launch.js'
import { getProject, remember } from './projects.js'

async function body(c: Context): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json()
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function fail(c: Context, e: unknown) {
  if (e instanceof Conflict) return c.json(errorBody(e.code, e.vars), 409)
  if (e instanceof RangeError) return c.json(errorBody('invalidName'), 400)
  if (e instanceof GhError) return c.json(errorBody('github', { detail: e.message }), 502)
  return c.json(errorBody('internal', { detail: e instanceof Error ? e.message : String(e) }), 500)
}

export function register(app: Hono, deps: Deps): void {
  // Compte et dossiers relus à chaque requête : le compte est détecté après createApp et POST /api/config les change à chaud.
  app.post('/api/remotes/:name/clone', async (c) => {
    const { owner, projectsRoot } = deps.config
    if (!owner) return c.json(errorBody('noOwner'), 409)
    try {
      const path = await cloneRepo(deps.run, owner, c.req.param('name'), projectsRoot)
      clearCaches()
      const p: LocalProject = { id: projectId(path), name: c.req.param('name'), path, repo: { owner, name: c.req.param('name') }, duplicates: [] }
      remember(p)
      return c.json(p, 201)
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/projects/:id/publish', async (c) => {
    const { owner } = deps.config
    if (!owner) return c.json(errorBody('noOwner'), 409)
    const project = await getProject(c.req.param('id'), deps)
    if (!project) return c.json(errorBody('unknownProject'), 404)
    const b = await body(c)
    if (typeof b.repoName !== 'string') return c.json(errorBody('repoNameRequired'), 400)
    try {
      const repo = await publishProject(deps.run, owner, project.path, b.repoName, b.isPublic === true, deps.config.labelSet)
      clearCaches()
      const updated: LocalProject = { ...project, repo }
      remember(updated)
      return c.json(updated)
    } catch (e) {
      return fail(c, e)
    }
  })

  app.post('/api/new-project', async (c) => {
    const { owner, projectsRoot } = deps.config
    if (!owner) return c.json(errorBody('noOwner'), 409)
    const b = await body(c)
    if (typeof b.name !== 'string' || !isValidNewProjectName(b.name)) return c.json(errorBody('invalidName'), 400)
    try {
      const { path, repo } = await createNewProject(deps.run, owner, projectsRoot, b.name, b.isPublic === true, deps.config.labelSet, deps.now(), { lang: deps.config.language, kickoff: deps.config.skills.kickoff })
      clearCaches()
      const p: LocalProject = { id: projectId(path), name: b.name, path, repo, duplicates: [] }
      remember(p)
      // Le projet est créé même si le terminal ne peut pas s'ouvrir (chemin refusé, aucun terminal) : on le dit.
      const l = claudeLaunch(path, { skill: deps.config.skills.kickoff }, launchCtx(deps))
      if ('error' in l) return c.json({ ...p, launchError: l } satisfies NewProjectResult, 201)
      deps.spawnDetached(l.cmd, l.args)
      return c.json(p satisfies NewProjectResult, 201)
    } catch (e) {
      return fail(c, e)
    }
  })
}

import type { Context, Hono } from 'hono'
import { errorBody, type ErrorCode, type ErrorVars } from '../../shared/errors.js'
import type { Effort, Impact, RepoRef } from '../../shared/types.js'
import type { Deps } from '../app.js'
import { clearCaches } from '../cache.js'
import { pickCurrentSprint } from '../domain/sprint.js'
import { GhError } from '../github/gh.js'
import { ensureLabels, repoLabelSet, standardLabels } from '../github/labels.js'
import { addToSprint, createIdea, createJournal, createSprint, findJournal, listOpenMilestones, setIdeaLabels } from '../github/write.js'
import type { IdeaLabels } from '../github/write.js'
import { getProject } from './projects.js'

/** Requête mal formée (400) : le code et les variables servent à l'interface. */
class BadRequest extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly vars?: ErrorVars,
  ) {
    super(code)
  }
}

const EFFORTS = ['S', 'M', 'L']
const IMPACTS = ['high', 'medium', 'low']

async function body(c: Context): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json()
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function text(v: unknown, field: string, required: boolean, label = false): string | undefined {
  if (v === undefined || v === null || v === '') {
    if (required) throw new BadRequest('fieldRequired', { field })
    return undefined
  }
  if (typeof v !== 'string') throw new BadRequest('fieldInvalid', { field })
  const t = v.trim()
  if (!t && required) throw new BadRequest('fieldRequired', { field })
  if (t.length > 200 || (label ? /[\r\n,]/ : /[\r\n]/).test(t)) throw new BadRequest('fieldInvalid', { field })
  return t || undefined
}

function ideaLabels(b: Record<string, unknown>): IdeaLabels {
  const out: IdeaLabels = {}
  const theme = text(b.theme, 'theme', false, true)
  if (theme && theme.length > 44) throw new BadRequest('themeTooLong')
  if (theme) out.theme = theme
  if (b.effort !== undefined && b.effort !== null && b.effort !== '') {
    if (typeof b.effort !== 'string' || !EFFORTS.includes(b.effort)) throw new BadRequest('fieldInvalid', { field: 'effort' })
    out.effort = b.effort as Effort
  }
  if (b.impact !== undefined && b.impact !== null && b.impact !== '') {
    if (typeof b.impact !== 'string' || !IMPACTS.includes(b.impact)) throw new BadRequest('fieldInvalid', { field: 'impact' })
    out.impact = b.impact as Impact
  }
  return out
}

export function register(app: Hono, deps: Deps): void {
  const handle = (fn: (c: Context, repo: RepoRef) => Promise<Response>) => async (c: Context): Promise<Response> => {
    const project = await getProject(c.req.param('id') ?? '', deps)
    if (!project) return c.json(errorBody('unknownProject'), 404)
    if (!project.repo) return c.json(errorBody('noRepo'), 400)
    try {
      const res = await fn(c, project.repo)
      clearCaches()
      return res
    } catch (e) {
      if (e instanceof BadRequest) return c.json(errorBody(e.code, e.vars), 400)
      if (e instanceof GhError) return c.json((e.message ? errorBody('github', { detail: e.message }) : errorBody('githubUnreachable')), 502)
      return c.json(errorBody('internal', { detail: e instanceof Error ? e.message : String(e) }), 500)
    }
  }
  const issueNumber = (c: Context): number => {
    const n = Number(c.req.param('n'))
    if (!Number.isInteger(n) || n <= 0) throw new BadRequest('invalidNumber')
    return n
  }

  app.post('/api/projects/:id/ideas', handle(async (c, repo) => {
    const b = await body(c)
    const title = text(b.title, 'title', true)!
    const labels = ideaLabels(b)
    return c.json(await createIdea(deps.run, repo, await repoLabelSet(deps.run, repo, deps.config.labelSet), { title, ...labels }))
  }))

  app.post('/api/projects/:id/issues/:n/labels', handle(async (c, repo) => {
    const n = issueNumber(c)
    const labels = ideaLabels(await body(c))
    await setIdeaLabels(deps.run, repo, await repoLabelSet(deps.run, repo, deps.config.labelSet), n, labels)
    return c.json({ ok: true })
  }))

  app.post('/api/projects/:id/issues/:n/sprint', handle(async (c, repo) => {
    const n = issueNumber(c)
    const set = await repoLabelSet(deps.run, repo, deps.config.labelSet)
    await ensureLabels(deps.run, repo, set, standardLabels(set).map((l) => l.name))
    const sprint = pickCurrentSprint(await listOpenMilestones(deps.run, repo))
    if (!sprint) return c.json(errorBody('noSprint'), 409)
    await addToSprint(deps.run, repo, n, sprint.title)
    return c.json({ ok: true, sprint: sprint.title })
  }))

  app.post('/api/projects/:id/sprints', handle(async (c, repo) => {
    const b = await body(c)
    const title = text(b.title, 'title', true)!
    const dueOn = text(b.dueOn, 'dueOn', false)
    const set = await repoLabelSet(deps.run, repo, deps.config.labelSet)
    await ensureLabels(deps.run, repo, set, standardLabels(set).map((l) => l.name))
    if (dueOn && (!/^\d{4}-\d{2}-\d{2}$/.test(dueOn) || Number.isNaN(Date.parse(dueOn)))) throw new BadRequest('invalidDate')
    return c.json(await createSprint(deps.run, repo, { title, dueOn }))
  }))

  app.post('/api/projects/:id/journal', handle(async (c, repo) => {
    const set = await repoLabelSet(deps.run, repo, deps.config.labelSet)
    await ensureLabels(deps.run, repo, set, ['journal'])
    const existing = await findJournal(deps.run, repo)
    if (existing) return c.json({ ...errorBody('journalExists'), ...existing }, 409)
    return c.json(await createJournal(deps.run, repo, set))
  }))
}

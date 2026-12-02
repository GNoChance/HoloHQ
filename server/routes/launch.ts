import type { Hono } from 'hono'
import { errorBody } from '../../shared/errors.js'
import type { Deps } from '../app.js'
import { claudeLaunch, editorLaunch, launchCtx } from '../launch.js'
import { listSkills } from '../skills.js'
import { getProject } from './projects.js'

export function register(app: Hono, deps: Deps): void {
  app.get('/api/projects/:id/skills', async (c) => {
    const p = await getProject(c.req.param('id'), deps)
    if (!p) return c.json(errorBody('unknownProject'), 404)
    return c.json(await (deps.listSkills ?? listSkills)(p.path, deps.config))
  })

  app.post('/api/projects/:id/launch', async (c) => {
    const p = await getProject(c.req.param('id'), deps)
    if (!p) return c.json(errorBody('unknownProject'), 404)
    const body: unknown = await c.req.json().catch(() => null)
    const skill = typeof body === 'object' && body !== null ? (body as { skill?: unknown }).skill : undefined
    if (typeof skill !== 'string') return c.json(errorBody('skillMissing'), 400)
    const known = await (deps.listSkills ?? listSkills)(p.path, deps.config)
    if (!known.some((s) => s.name === skill)) return c.json(errorBody('skillUnknown'), 400)
    const l = claudeLaunch(p.path, skill, launchCtx(deps))
    if ('error' in l) return c.json(l, 400)
    deps.spawnDetached(l.cmd, l.args)
    return c.json({ ok: true }, 202)
  })

  app.post('/api/projects/:id/open-vscode', async (c) => {
    const p = await getProject(c.req.param('id'), deps)
    if (!p) return c.json(errorBody('unknownProject'), 404)
    const ctx = launchCtx(deps)
    const editor = deps.config.editorCommand
    // Sous Windows, `cmd.exe /c code` démarre toujours : sans cette vérification, un éditeur absent passerait inaperçu.
    if (!ctx.has(editor)) return c.json(errorBody('editorNotFound', { editor }), 400)
    const l = editorLaunch(p.path, editor, ctx.platform)
    if ('error' in l) return c.json(l, 400)
    deps.spawnDetached(l.cmd, l.args)
    return c.json({ ok: true }, 202)
  })
}

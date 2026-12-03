import type { Hono } from 'hono'
import { errorBody } from '../../shared/errors.js'
import type { Deps } from '../app.js'
import { NEW_SKILL_PROMPT } from '../claude/prompt.js'
import { claudeLaunch, editorLaunch, launchCtx, type ClaudeWhat } from '../launch.js'
import { listSkills } from '../skills.js'
import { conversationsOf } from './conversations.js'
import { getProject } from './projects.js'

type LaunchBody = { skill: string } | { resume: string } | { continue: true } | { newSkill: true }

/** Corps strict : un objet avec exactement une clé parmi les quatre, de la bonne forme ; sinon null. */
function parseLaunchBody(body: unknown): LaunchBody | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null
  const entries = Object.entries(body)
  if (entries.length !== 1) return null
  const [key, value] = entries[0]
  if ((key === 'skill' || key === 'resume') && typeof value === 'string') return key === 'skill' ? { skill: value } : { resume: value }
  if (key === 'continue' && value === true) return { continue: true }
  if (key === 'newSkill' && value === true) return { newSkill: true }
  return null
}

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
    const req = parseLaunchBody(body)
    if (!req) return c.json(errorBody('launchBodyInvalid'), 400)
    let what: ClaudeWhat
    if ('skill' in req) {
      const known = await (deps.listSkills ?? listSkills)(p.path, deps.config)
      if (!known.some((s) => s.name === req.skill)) return c.json(errorBody('skillUnknown'), 400)
      what = { skill: req.skill }
    } else if ('resume' in req) {
      const r = await conversationsOf(p.path, deps)
      if (!r.readable || !r.items.some((x) => x.id === req.resume)) return c.json(errorBody('conversationUnknown'), 400)
      what = { resume: req.resume }
    } else if ('continue' in req) {
      what = { continue: true }
    } else {
      // La consigne vient du code (langue des réglages), jamais du corps de la requête.
      what = { prompt: NEW_SKILL_PROMPT[deps.config.language] }
    }
    const l = claudeLaunch(p.path, what, launchCtx(deps))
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

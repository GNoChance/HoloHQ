import type { Hono } from 'hono'
import { errorBody } from '../../shared/errors.js'
import type { ConversationsResult } from '../../shared/types.js'
import type { Deps } from '../app.js'
import { getProject } from './projects.js'

/** Conversations d'un projet ; toute erreur du lecteur (ou son absence de lecture) donne `{ readable: false }`. */
export async function conversationsOf(path: string, deps: Deps): Promise<ConversationsResult> {
  if (!deps.conversations) return { readable: true, items: [] }
  try {
    return await deps.conversations(path)
  } catch {
    return { readable: false }
  }
}

export function register(app: Hono, deps: Deps): void {
  app.get('/api/projects/:id/conversations', async (c) => {
    const p = await getProject(c.req.param('id'), deps)
    if (!p) return c.json(errorBody('unknownProject'), 404)
    return c.json(await conversationsOf(p.path, deps))
  })
}

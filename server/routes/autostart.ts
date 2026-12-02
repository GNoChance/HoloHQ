import type { Hono } from 'hono'
import { errorBody } from '../../shared/errors.js'
import type { Deps } from '../app.js'

export function register(app: Hono, deps: Deps): void {
  app.post('/api/autostart', async (c) => {
    let body: unknown
    try {
      body = await c.req.json()
    } catch {
      return c.json(errorBody('invalidJson'), 400)
    }
    const enabled = body !== null && typeof body === 'object' ? (body as { enabled?: unknown }).enabled : undefined
    if (typeof enabled !== 'boolean') return c.json(errorBody('fieldInvalid', { field: 'enabled' }), 400)
    if (!deps.runAutostart) return c.json(errorBody('autostartFailed', { detail: 'unavailable' }), 500)
    const r = await deps.runAutostart(enabled ? 'on' : 'off')
    if (!r.ok) return c.json(errorBody('autostartFailed', { detail: r.detail }), 500)
    return c.json({ ok: true })
  })
}

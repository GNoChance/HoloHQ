import type { MiddlewareHandler } from 'hono'
import { errorBody } from '../shared/errors.js'
import type { HoloConfig } from '../shared/types.js'

export function guard(config: HoloConfig): MiddlewareHandler {
  const hosts = new Set([`localhost:${config.port}`, `127.0.0.1:${config.port}`])
  const origins = new Set(config.allowedOrigins)
  return async (c, next) => {
    const host = c.req.header('host')
    if (!host || !hosts.has(host)) return c.json(errorBody('hostRefused'), 403)
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      if (c.req.header('x-holohq') !== '1') return c.json(errorBody('missingHeader'), 403)
      const origin = c.req.header('origin')
      if (!origin || !origins.has(origin)) return c.json(errorBody('originRefused'), 403)
    }
    await next()
  }
}

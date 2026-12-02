import { describe, expect, it } from 'vitest'
import { createApp } from '../server/app.js'
import { TEST_CONFIG as DEFAULTS, TEST_SETUP } from './helpers/config.js'

const app = createApp({ setup: TEST_SETUP,
  config: { ...DEFAULTS, allowedOrigins: ['http://localhost:4242'] },
  run: async () => ({ stdout: '', stderr: '', code: 0 }),
  now: () => new Date('2026-01-01T00:00:00Z'),
  spawnDetached: () => {},
})

const host = { Host: 'localhost:4242' }
const post = (headers: Record<string, string>) => app.request('/api/refresh', { method: 'POST', headers })

describe('garde Host', () => {
  it('accepte localhost:4242', async () => {
    const res = await app.request('/api/health', { headers: host })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, app: 'holohq', demo: false })
  })
  it('accepte 127.0.0.1:4242', async () => {
    const res = await app.request('/api/health', { headers: { Host: '127.0.0.1:4242' } })
    expect(res.status).toBe(200)
  })
  it('refuse evil.com', async () => {
    const res = await app.request('/api/health', { headers: { Host: 'evil.com' } })
    expect(res.status).toBe(403)
  })
})

describe('garde X-HoloHQ et Origin (non-GET)', () => {
  it('accepte avec X-HoloHQ et Origin valides', async () => {
    const res = await post({ ...host, 'X-HoloHQ': '1', Origin: 'http://localhost:4242' })
    expect(res.status).toBe(200)
  })
  it('refuse sans X-HoloHQ', async () => {
    expect((await post({ ...host, Origin: 'http://localhost:4242' })).status).toBe(403)
  })
  it('refuse Origin étrangère', async () => {
    expect((await post({ ...host, 'X-HoloHQ': '1', Origin: 'https://evil.com' })).status).toBe(403)
  })
  it('refuse sans Origin', async () => {
    expect((await post({ ...host, 'X-HoloHQ': '1' })).status).toBe(403)
  })
  it('refuse un Host étranger même avec le reste valide', async () => {
    expect((await post({ Host: 'evil.com', 'X-HoloHQ': '1', Origin: 'http://localhost:4242' })).status).toBe(403)
  })
})

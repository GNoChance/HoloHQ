import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.js'
import { TEST_CONFIG as DEFAULTS, TEST_SETUP } from './helpers/config.js'
import type { Run } from '../server/exec.js'

const root = await mkdtemp(join(tmpdir(), 'holohq-commits-'))
afterAll(() => rm(root, { recursive: true, force: true }))

describe('GET /api/projects/:id/commits', () => {
  it('renvoie les 5 derniers commits parsés, 404 si inconnu', async () => {
    await mkdir(join(root, 'p', '.git'), { recursive: true })
    const calls: string[][] = []
    const run: Run = async (_c, args) => {
      if (args.includes('remote')) return { stdout: '', stderr: '', code: 2 }
      if (args.includes('status')) return { stdout: '## main\n', stderr: '', code: 0 }
      calls.push(args)
      return { stdout: 'a1\x1f2026-12-01T10:00:00Z\x1ffeat: un\nb2\x1f2026-11-30T10:00:00Z\x1ffix: deux\n', stderr: '', code: 0 }
    }
    const app = createApp({ setup: TEST_SETUP, config: { ...DEFAULTS, allowedOrigins: ['http://localhost:4242'], roots: [root], exclude: [] }, run, now: () => new Date(), spawnDetached: () => {} })
    const h = { Host: 'localhost:4242' }
    const list = (await (await app.request('/api/projects', { headers: h })).json()) as Array<{ id: string }>
    const res = await app.request(`/api/projects/${list[0].id}/commits`, { headers: h })
    expect(await res.json()).toEqual([
      { hash: 'a1', date: '2026-12-01T10:00:00Z', subject: 'feat: un' },
      { hash: 'b2', date: '2026-11-30T10:00:00Z', subject: 'fix: deux' },
    ])
    expect(calls.some((a) => a.includes('-5'))).toBe(true)
    expect((await app.request('/api/projects/inconnu/commits', { headers: h })).status).toBe(404)
  })
})

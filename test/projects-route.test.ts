import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.js'
import { TEST_CONFIG as DEFAULTS, TEST_SETUP } from './helpers/config.js'
import { findProject } from '../server/routes/projects.js'
import type { Run } from '../server/exec.js'

const root = await mkdtemp(join(tmpdir(), 'holohq-route-'))
afterAll(() => rm(root, { recursive: true, force: true }))

describe('GET /api/projects', () => {
  it('trie par dernier commit décroissant, erreur par projet isolée', async () => {
    for (const n of ['old', 'new', 'bad']) await mkdir(join(root, n, '.git'), { recursive: true })
    const run: Run = async (_c, args) => {
      const path = args[1]
      if (args.includes('remote')) return { stdout: '', stderr: '', code: 2 }
      if (path.endsWith('bad')) return { stdout: '', stderr: 'boom', code: 128 }
      if (args.includes('status')) return { stdout: '## main\n', stderr: '', code: 0 }
      const d = path.endsWith('new') ? '2026-11-01T00:00:00Z' : '2025-01-01T00:00:00Z'
      return { stdout: `h\x1f${d}\x1fs\n`, stderr: '', code: 0 }
    }
    const app = createApp({ setup: TEST_SETUP, config: { ...DEFAULTS, allowedOrigins: ['http://localhost:4242'], roots: [root], exclude: [] }, run, now: () => new Date(), spawnDetached: () => {} })
    const res = await app.request('/api/projects', { headers: { Host: 'localhost:4242' } })
    const body = (await res.json()) as Array<{ name: string; id: string; git: { error?: string } }>
    expect(body.map((p) => p.name)).toEqual(['new', 'old', 'bad'])
    expect(body[2].git.error).toBe('boom')
    expect(findProject(body[0].id)?.name).toBe('new')
  })
})

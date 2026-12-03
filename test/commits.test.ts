import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.js'
import { TEST_CONFIG as DEFAULTS, TEST_SETUP } from './helpers/config.js'
import type { Run } from '../server/exec.js'

const root = await mkdtemp(join(tmpdir(), 'holohq-commits-'))
afterAll(() => rm(root, { recursive: true, force: true }))
await mkdir(join(root, 'p', '.git'), { recursive: true })

const ok = (stdout: string) => ({ stdout, stderr: '', code: 0 })
const LOG = 'a1b2c3d\x1f2026-12-01T10:00:00Z\x1ffeat: un\nb2c3d4e\x1f2026-11-30T10:00:00Z\x1ffix: deux\n'

/** Appli avec un faux git : `remote` (sortie de `git remote`), `unpushed` (sortie de rev-list), `log` (code et sortie). */
async function setup(o: { remote?: string; remoteCode?: number; unpushed?: string; log?: ReturnType<typeof ok> } = {}) {
  const calls: string[][] = []
  const run: Run = async (_c, args) => {
    if (args.includes('get-url')) return { stdout: '', stderr: '', code: 2 }
    if (args.includes('status')) return ok('## main\n')
    calls.push(args)
    const sub = args[2]
    if (sub === 'log') return o.log ?? ok(LOG)
    if (sub === 'remote') return { stdout: o.remote ?? 'origin\n', stderr: '', code: o.remoteCode ?? 0 }
    if (sub === 'rev-list') return ok(o.unpushed ?? '')
    return { stdout: '', stderr: '', code: 1 }
  }
  const app = createApp({ setup: TEST_SETUP, config: { ...DEFAULTS, allowedOrigins: ['http://localhost:4242'], roots: [root], exclude: [] }, run, now: () => new Date(), spawnDetached: () => {} })
  const h = { Host: 'localhost:4242' }
  const list = (await (await app.request('/api/projects', { headers: h })).json()) as Array<{ id: string }>
  return { calls, get: (id = list[0].id) => app.request(`/api/projects/${id}/commits`, { headers: h }) }
}

describe('GET /api/projects/:id/commits', () => {
  it('8 commits, 404 si inconnu', async () => {
    const s = await setup()
    const res = await s.get()
    expect(res.status).toBe(200)
    expect((await res.json()) as unknown[]).toHaveLength(2)
    expect(s.calls.find((a) => a.includes('-8'))).toEqual(['-C', expect.any(String), 'log', '-8', '--format=%h%x1f%cI%x1f%s'])
    expect((await s.get('inconnu')).status).toBe(404)
  })
  it('unpushed from rev-list --max-count=8 --not --remotes', async () => {
    const s = await setup({ unpushed: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678\n' })
    expect(await (await s.get()).json()).toEqual([
      { hash: 'a1b2c3d', date: '2026-12-01T10:00:00Z', subject: 'feat: un', unpushed: true },
      { hash: 'b2c3d4e', date: '2026-11-30T10:00:00Z', subject: 'fix: deux', unpushed: false },
    ])
    expect(s.calls.some((a) => a.slice(2).join(' ') === 'rev-list --max-count=8 HEAD --not --remotes')).toBe(true)
  })
  it('no remote gives unpushed null', async () => {
    for (const o of [{ remote: '' }, { remote: '\n' }, { remoteCode: 1 }]) {
      const s = await setup(o)
      const body = (await (await s.get()).json()) as Array<{ unpushed: unknown }>
      expect(body.map((c) => c.unpushed)).toEqual([null, null])
      expect(s.calls.some((a) => a[2] === 'rev-list')).toBe(false)
    }
  })
  it('not a git repo or no commit gives []', async () => {
    const s = await setup({ log: { stdout: '', stderr: 'fatal', code: 128 } })
    expect(await (await s.get()).json()).toEqual([])
  })
})

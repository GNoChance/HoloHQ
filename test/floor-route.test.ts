import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, type Deps } from '../server/app.js'
import { clearCaches } from '../server/cache.js'
import type { RawAgent } from '../server/claude/floor.js'
import type { Run } from '../server/exec.js'
import type { FloorData } from '../shared/types.js'
import { TEST_CONFIG as DEFAULTS, TEST_SETUP } from './helpers/config.js'

const root = await mkdtemp(join(tmpdir(), 'holohq-floor-'))
afterAll(() => rm(root, { recursive: true, force: true }))
await mkdir(join(root, 'p', '.git'), { recursive: true })
await mkdir(join(root, 'q', '.git'), { recursive: true })
beforeEach(() => clearCaches())

const ts = '2026-12-01T10:00:00Z'
const raw = (o: Partial<RawAgent>): RawAgent => ({
  id: 's', kind: 'session', parentId: null, state: 'working', title: 't', role: null, model: null, task: null,
  action: null, since: ts, updatedAt: ts, cwd: null, paths: [], ...o,
})

function setup(run: Run, floor?: Deps['floor'], now = () => new Date('2026-12-03T00:00:00Z'), roots = [root]) {
  const deps: Deps = {
    setup: TEST_SETUP,
    config: { ...DEFAULTS, allowedOrigins: ['http://localhost:4242'], roots, exclude: [] },
    run,
    now,
    spawnDetached: () => {},
    launchHost: { platform: process.platform, env: {}, has: () => true },
    floor,
  }
  return createApp(deps)
}
const get = (app: ReturnType<typeof setup>) => app.request('/api/floor', { headers: { Host: 'localhost:4242' } })
const git: Run = async (_c, args) => {
  if (args.includes('status')) return { stdout: '## main\n', stderr: '', code: 0 }
  if (args.includes('log')) return { stdout: '2026-12-02T00:00:00Z\n', stderr: '', code: 0 }
  if (args.includes('worktree')) return { stdout: '', stderr: 'boom', code: 128 }
  return { stdout: '', stderr: '', code: 1 }
}

describe('/api/floor', () => {
  it('route: shape and attribution', async () => {
    const p = join(root, 'p').replace(/\\/g, '/')
    const q = join(root, 'q').replace(/\\/g, '/')
    const app = setup(git, async () => ({
      readable: true,
      agents: [
        raw({ id: 's1', cwd: `${p}/src` }),
        raw({ id: 'c1', kind: 'subagent', parentId: 's1', cwd: null }),
        raw({ id: 's2', cwd: '/elsewhere', paths: [[`${q}/a.ts`]] }),
        raw({ id: 's3', cwd: '/elsewhere' }),
      ],
    }))
    const res = await get(app)
    expect(res.status).toBe(200)
    const body = (await res.json()) as FloorData
    expect(body.generatedAt).toBe('2026-12-03T00:00:00.000Z')
    expect(body.readable).toBe(true)
    expect(body.projects.map((x) => x.name).sort()).toEqual(['p', 'q'])
    const proj = (n: string) => body.projects.find((x) => x.name === n)!.id
    const by = Object.fromEntries(body.agents.map((a) => [a.id, a]))
    expect(by.s1.projectId).toBe(proj('p'))
    expect(by.c1.projectId).toBe(proj('p'))
    expect(by.s2.projectId).toBe(proj('q'))
    expect(by.s3.projectId).toBeNull()
    for (const a of body.agents) {
      expect(a).not.toHaveProperty('cwd')
      expect(a).not.toHaveProperty('paths')
    }
  })
  it('route: a subagent listed before its session, and a session placed by its subagents', async () => {
    const q = join(root, 'q').replace(/\\/g, '/')
    const app = setup(git, async () => ({ readable: true, agents: [raw({ id: 'c1', kind: 'subagent', parentId: 's1', paths: [[`${q}/a.ts`]] }), raw({ id: 's1', cwd: '/elsewhere' })] }))
    const body = (await (await get(app)).json()) as FloorData
    expect(new Set(body.agents.map((a) => a.projectId))).toEqual(new Set([body.projects.find((x) => x.name === 'q')!.id]))
  })
  it('route: only light git commands, none that can take the index lock, at most every 5 minutes', async () => {
    const calls: string[][] = []
    let now = Date.parse('2026-12-03T00:00:00Z')
    const run: Run = async (c, args) => {
      calls.push(args)
      return git(c, args)
    }
    const app = setup(run, undefined, () => new Date(now))
    const first = (await (await get(app)).json()) as FloorData
    expect(first.projects.find((x) => x.name === 'p')).toMatchObject({ tier: 'actif', lastActivity: '2026-12-02T00:00:00Z' })
    const n = calls.length
    // Par dépôt : remote (découverte), date du dernier commit, worktrees.
    expect(n).toBe(6)
    for (const args of calls) {
      expect(args).toContain('--no-optional-locks')
      expect(args).not.toContain('status')
    }
    now += 5 * 60_000 - 1
    await get(app)
    expect(calls).toHaveLength(n)
    now += 1
    await get(app)
    expect(calls).toHaveLength(2 * n)
  })
  it('route: the tier follows the clock and the rule of the home page, without git', async () => {
    let now = Date.parse('2026-12-08T23:58:00Z')
    const app = setup(git, undefined, () => new Date(now))
    const tier = async () => ((await (await get(app)).json()) as FloorData).projects[0].tier
    expect(await tier()).toBe('actif')
    now = Date.parse('2026-12-09T00:01:00Z')
    expect(await tier()).toBe('recent')
  })
  it('route: agents of a second clone of a repo belong to its project', async () => {
    const two = await mkdtemp(join(tmpdir(), 'holohq-clones-'))
    try {
      for (const d of ['one', 'copy']) await mkdir(join(two, d, '.git'), { recursive: true })
      const run: Run = async (c, args) => (args.includes('get-url') ? { stdout: 'https://github.com/octo/demo.git\n', stderr: '', code: 0 } : git(c, args))
      const app = setup(run, async () => ({ readable: true, agents: ['one', 'copy'].map((d) => raw({ id: d, cwd: join(two, d) })) }), undefined, [two])
      const body = (await (await get(app)).json()) as FloorData
      expect(body.projects).toHaveLength(1)
      expect(body.agents.map((a) => a.projectId)).toEqual([body.projects[0].id, body.projects[0].id])
    } finally {
      await rm(two, { recursive: true, force: true })
    }
  })
  it('route: reader throws', async () => {
    const res = await get(setup(git, async () => { throw new Error('x') }))
    expect(res.status).toBe(200)
    const body = (await res.json()) as FloorData
    expect(body.readable).toBe(false)
    expect(body.agents).toEqual([])
  })
  it('route: no reader gives an empty readable floor', async () => {
    const body = (await (await get(setup(git))).json()) as FloorData
    expect(body.readable).toBe(true)
    expect(body.agents).toEqual([])
  })
  it('route: worktree failure tolerated', async () => {
    const p = join(root, 'p').replace(/\\/g, '/')
    const run: Run = async (c, args) => {
      if (args.includes('worktree')) throw new Error('no git')
      return git(c, args)
    }
    const res = await get(setup(run, async () => ({ readable: true, agents: [raw({ cwd: p })] })))
    expect(res.status).toBe(200)
    const body = (await res.json()) as FloorData
    expect(body.agents[0].projectId).not.toBeNull()
  })
})

import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.js'
import { clearCaches } from '../server/cache.js'
import { TEST_CONFIG as DEFAULTS, TEST_SETUP } from './helpers/config.js'
import type { Run } from '../server/exec.js'
import { GhError, ghGraphql } from '../server/github/gh.js'

const root = await mkdtemp(join(tmpdir(), 'holohq-remotes-'))
afterAll(() => rm(root, { recursive: true, force: true }))
beforeEach(() => clearCaches())

const node = (name: string, extra = {}) => ({
  name,
  url: `https://github.com/octocat/${name}`,
  isPrivate: true,
  isFork: false,
  isArchived: false,
  pushedAt: '2026-01-01T00:00:00Z',
  pullRequests: { totalCount: 2 },
  ...extra,
})

describe('GET /api/remotes', () => {
  it('rapproche le local, exclut forks et archivés sauf all=1', async () => {
    await mkdir(join(root, 'my-app', '.git'), { recursive: true })
    const run: Run = async (cmd, args) => {
      if (cmd === 'gh') {
        const nodes = [
          node('side-project', { pushedAt: '2025-01-01T00:00:00Z' }),
          node('my-app'),
          node('forked', { isFork: true }),
          node('old', { isArchived: true }),
        ]
        const data = { data: { repositoryOwner: { repositories: { nodes } } } }
        return { stdout: JSON.stringify(data), stderr: '', code: 0 }
      }
      if (args.includes('remote')) return { stdout: 'https://github.com/octocat/my-app.git\n', stderr: '', code: 0 }
      return { stdout: '', stderr: '', code: 1 }
    }
    const config = { ...DEFAULTS, allowedOrigins: ['http://localhost:4242'], roots: [root], exclude: [] }
    const app = createApp({ setup: TEST_SETUP, config, run, now: () => new Date(), spawnDetached: () => {} })
    const h = { headers: { Host: 'localhost:4242' } }
    const a = (await (await app.request('/api/remotes', h)).json()) as Array<{
      name: string
      localPath: string | null
      openPrs: number
    }>
    expect(a.map((r) => r.name)).toEqual(['my-app', 'side-project'])
    expect(a[0].localPath).toBe(join(root, 'my-app'))
    expect(a[0].openPrs).toBe(2)
    expect(a[1].localPath).toBeNull()
    const b = (await (await app.request('/api/remotes?all=1', h)).json()) as unknown[]
    expect(b).toHaveLength(4)
  })
})

describe('ghGraphql', () => {
  it('lève GhError avec le stderr', async () => {
    const run: Run = async () => ({ stdout: '', stderr: 'not logged in', code: 1 })
    const p = ghGraphql(run, 'query{}', { a: 'b' })
    await expect(p).rejects.toBeInstanceOf(GhError)
    await expect(p).rejects.toThrow('not logged in')
  })
})

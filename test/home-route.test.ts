import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.js'
import { clearCaches } from '../server/cache.js'
import { TEST_CONFIG as DEFAULTS, TEST_SETUP } from './helpers/config.js'
import type { Run } from '../server/exec.js'
import type { HomeData } from '../shared/types.js'

const NOW = new Date('2026-12-02T12:00:00Z')
const root = await mkdtemp(join(tmpdir(), 'holohq-home-'))
afterAll(() => rm(root, { recursive: true, force: true }))
beforeEach(() => clearCaches())

await mkdir(join(root, 'my-app', '.git'), { recursive: true })
await mkdir(join(root, 'vieux', '.git'), { recursive: true })

interface Opts {
  ghOffline?: boolean
  status?: (name: string) => { stdout: string; code: number; stderr?: string }
  counts?: { milestones: number }
  /** Le dépôt de my-app est archivé : /api/remotes (sans all=1) le masque, ses badges aussi. */
  archived?: boolean
}

const repoList = (archived = false) => ({ data: { repositoryOwner: { repositories: { nodes: [
  { name: 'my-app', url: 'u', isPrivate: true, isFork: false, isArchived: archived, pushedAt: '2026-12-01T00:00:00Z', pullRequests: { totalCount: 3 } },
] } } } })
const detailMain = { data: { repository: {
  milestones: { nodes: [{ number: 3, title: 'Brique 2', dueOn: '2026-12-10T00:00:00Z', createdAt: '2026-11-01T00:00:00Z', open: { totalCount: 2 }, closed: { totalCount: 5 } }] },
  ideas: { nodes: [] }, bugs: { totalCount: 0 }, pullRequests: { totalCount: 9, nodes: [] },
  journal: { nodes: [{ number: 9, url: 'ju', comments: { nodes: [{ body: 'bossé sur le menu', url: 'cu', createdAt: '2026-12-01T10:00:00Z' }] } }] },
  label: { name: 'journal' },
} } }
const sprint = { data: { repository: { milestone: { issues: { nodes: [] } } } } }

const makeApp = (o: Opts = {}) => {
  const run: Run = async (cmd, args) => {
    if (cmd === 'git') {
      const name = args[1].endsWith('my-app') ? 'my-app' : 'vieux'
      if (args.includes('remote')) {
        return name === 'my-app' ? { stdout: 'https://github.com/octocat/my-app.git\n', stderr: '', code: 0 } : { stdout: '', stderr: '', code: 2 }
      }
      if (args.includes('status')) {
        const r = o.status?.(name) ?? { stdout: '## main\n', code: 0 }
        return { stdout: r.stdout, stderr: r.stderr ?? '', code: r.code }
      }
      if (args.includes('log')) {
        const date = name === 'my-app' ? '2026-12-01T10:00:00Z' : '2025-03-01T10:00:00Z'
        return { stdout: `abc\x1f${date}\x1fsujet ${name}\n`, stderr: '', code: 0 }
      }
      return { stdout: '', stderr: '', code: 0 }
    }
    if (o.ghOffline) return { stdout: '', stderr: 'offline', code: 1 }
    const query = args.find((a) => a.startsWith('query=')) ?? ''
    if (query.includes('repositoryOwner')) return { stdout: JSON.stringify(repoList(o.archived)), stderr: '', code: 0 }
    if (query.includes('milestone(number')) return { stdout: JSON.stringify(sprint), stderr: '', code: 0 }
    if (query.includes('milestones')) {
      if (o.counts) o.counts.milestones++
      return { stdout: JSON.stringify(detailMain), stderr: '', code: 0 }
    }
    return { stdout: '', stderr: 'requête inconnue', code: 1 }
  }
  return createApp({ setup: TEST_SETUP, config: { ...DEFAULTS, allowedOrigins: ['http://localhost:4242'], roots: [root], exclude: [] }, run, now: () => NOW, spawnDetached: () => {} })
}
const get = (app: ReturnType<typeof makeApp>, path: string) => app.request(path, { headers: { Host: 'localhost:4242' } })

describe('GET /api/home', () => {
  it('cas nominal', async () => {
    const app = makeApp()
    const res = await get(app, '/api/home')
    expect(res.status).toBe(200)
    const d = (await res.json()) as HomeData
    expect(d.projects.map((p) => p.name)).toEqual(['my-app', 'vieux'])
    expect(d.projects[0].tier).toBe('actif')
    expect(d.resume?.projectId).toBe(d.projects[0].id)
    expect(d.deadlines).toHaveLength(1)
    expect(d.github).toBe('ok')
    expect(d.projects[0].openPrs).toBe(3)
    expect(d.generatedAt).toBe(NOW.toISOString())
  })

  it('PR : dépôt archivé masqué comme dans /api/remotes, sans repli sur le détail', async () => {
    const d = (await (await get(makeApp({ archived: true }), '/api/home')).json()) as HomeData
    expect(d.projects[0].name).toBe('my-app')
    expect(d.projects[0].openPrs).toBe(0)
    expect(d.todo.some((t) => t.kind === 'prs')).toBe(false)
  })

  it('GitHub hors ligne : 200, erreur, todo dirty conservé', async () => {
    const app = makeApp({ ghOffline: true, status: (n) => ({ stdout: n === 'my-app' ? '## main\n M a.txt\n' : '## main\n', code: 0 }) })
    const res = await get(app, '/api/home')
    expect(res.status).toBe(200)
    const d = (await res.json()) as HomeData
    expect(d.github).toBe('erreur')
    expect(d.resume).toBeNull()
    expect(d.deadlines).toEqual([])
    expect(d.todo.some((t) => t.kind === 'dirty' && t.name === 'my-app')).toBe(true)
  })

  it('erreur git : projet présent en veille', async () => {
    const app = makeApp({ status: (n) => (n === 'vieux' ? { stdout: '', stderr: 'boom', code: 128 } : { stdout: '## main\n', code: 0 }) })
    const res = await get(app, '/api/home')
    expect(res.status).toBe(200)
    const d = (await res.json()) as HomeData
    expect(d.projects.find((p) => p.name === 'vieux')?.tier).toBe('veille')
  })

  it('cache partagé avec le détail', async () => {
    const counts = { milestones: 0 }
    const app = makeApp({ counts })
    const d = (await (await get(app, '/api/home')).json()) as HomeData
    expect(counts.milestones).toBe(1)
    const res = await get(app, `/api/projects/${d.projects[0].id}/detail`)
    expect(res.status).toBe(200)
    expect(counts.milestones).toBe(1)
  })

  it('refuse sans en-tête Host', async () => {
    expect((await makeApp().request('/api/home', { headers: { Host: 'evil.com' } })).status).toBe(403)
  })
})

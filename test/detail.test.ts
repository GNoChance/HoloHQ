import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.js'
import { clearCaches } from '../server/cache.js'
import { TEST_CONFIG as DEFAULTS, TEST_SETUP } from './helpers/config.js'
import type { Run } from '../server/exec.js'
import type { ProjectDetail } from '../shared/types.js'

const root = await mkdtemp(join(tmpdir(), 'holohq-detail-'))
afterAll(() => rm(root, { recursive: true, force: true }))
beforeEach(() => clearCaches())

await mkdir(join(root, 'gh', '.git'), { recursive: true })
await mkdir(join(root, 'local', '.git'), { recursive: true })

type GhReply = (query: string) => { stdout: string; code: number; stderr?: string }
const makeApp = (gh: GhReply) => {
  const run: Run = async (cmd, args) => {
    if (cmd === 'git') {
      if (args.includes('remote')) {
        return args[1].endsWith('gh')
          ? { stdout: 'https://github.com/octocat/gh.git\n', stderr: '', code: 0 }
          : { stdout: '', stderr: '', code: 2 }
      }
      if (args.includes('status')) return { stdout: '## main\n', stderr: '', code: 0 }
      return { stdout: '', stderr: '', code: 0 }
    }
    const query = args.find((a) => a.startsWith('query=')) ?? ''
    const r = gh(query)
    return { stdout: r.stdout, stderr: r.stderr ?? '', code: r.code }
  }
  return createApp({ setup: TEST_SETUP, config: { ...DEFAULTS, allowedOrigins: ['http://localhost:4242'], roots: [root], exclude: [] }, run, now: () => new Date(), spawnDetached: () => {} })
}
const get = (app: ReturnType<typeof makeApp>, path: string) => app.request(path, { headers: { Host: 'localhost:4242' } })
const idOf = async (app: ReturnType<typeof makeApp>, name: string): Promise<string> => {
  const list = (await (await get(app, '/api/projects')).json()) as Array<{ id: string; name: string; path: string }>
  return list.find((p) => p.path.endsWith(name))!.id
}

const issue = (n: number, labels: string[], milestone: number | null = null) => ({ number: n, title: `i${n}`, url: `u${n}`, state: 'OPEN', labels: { nodes: labels.map((name) => ({ name })) }, milestone: milestone ? { number: milestone } : null })

describe('GET /api/projects/:id/detail', () => {
  it('dépôt vide : sprint null, aucune idée, pas de journal, pas d’erreur', async () => {
    const empty = { data: { repository: { milestones: { nodes: [] }, ideas: { nodes: [] }, bugs: { totalCount: 0 }, pullRequests: { totalCount: 0, nodes: [] }, journal: { nodes: [] }, label: null } } }
    const app = makeApp(() => ({ stdout: JSON.stringify(empty), code: 0 }))
    const res = await get(app, `/api/projects/${await idOf(app, 'gh')}/detail`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ sprint: null, ideas: [], openBugs: 0, openPrs: 0, prs: [], journal: null, hasConvention: false })
  })

  it('dépôt riche : jalon, idées classées, PR, journal brut', async () => {
    const main = {
      data: {
        repository: {
          milestones: { nodes: [
            { number: 3, title: 'Brique 2', dueOn: '2026-12-10T00:00:00Z', createdAt: '2026-11-01T00:00:00Z', open: { totalCount: 2 }, closed: { totalCount: 5 } },
            { number: 4, title: 'Plus tard', dueOn: '2027-01-10T00:00:00Z', createdAt: '2026-11-02T00:00:00Z', open: { totalCount: 1 }, closed: { totalCount: 0 } },
          ] },
          ideas: { nodes: [issue(7, ['idée', 'thème:jeux', 'effort:S', 'impact:fort'])] },
          bugs: { totalCount: 2 },
          pullRequests: { totalCount: 1, nodes: [{ number: 12, title: 'Menu', url: 'pu', isDraft: false, author: { login: 'octocat' } }] },
          journal: { nodes: [{ number: 9, url: 'ju', comments: { nodes: [{ body: 'bossé sur le menu', url: 'cu', createdAt: '2026-12-01T10:00:00Z' }] } }] },
          label: { name: 'journal' },
        },
      },
    }
    const sprint = { data: { repository: { milestone: { issues: { nodes: [issue(1, [], 3)] } } } } }
    const app = makeApp((q) => ({ stdout: JSON.stringify(q.includes('milestone(number') ? sprint : main), code: 0 }))
    const d = (await (await get(app, `/api/projects/${await idOf(app, 'gh')}/detail`)).json()) as ProjectDetail
    expect(d.sprint).toMatchObject({ number: 3, open: 2, closed: 5, issues: [{ number: 1, milestone: 3 }] })
    expect(d.ideas[0]).toMatchObject({ theme: 'jeux', quadrant: 'tout-de-suite' })
    expect(d).toMatchObject({ openBugs: 2, openPrs: 1, hasConvention: true })
    expect(d.journal).toEqual({ number: 9, url: 'ju', sessions: [{ date: '', fait: 'bossé sur le menu', reste: '', prochaine: '', url: 'cu', createdAt: '2026-12-01T10:00:00Z' }] })
  })

  const repoWith = (over: Record<string, unknown>) => ({ data: { repository: { milestones: { nodes: [] }, ideas: { nodes: [] }, bugs: { totalCount: 0 }, pullRequests: { totalCount: 0, nodes: [] }, journal: { nodes: [] }, label: null, ...over } } })
  const detailOf = async (reply: unknown) => {
    clearCaches()
    const app = makeApp(() => ({ stdout: JSON.stringify(reply), code: 0 }))
    return (await (await get(app, `/api/projects/${await idOf(app, 'gh')}/detail`)).json()) as ProjectDetail
  }

  it('detail lists 5 newest PRs, author null when the account is deleted', async () => {
    const node = (n: number, author: { login: string } | null) => ({ number: n, title: `pr${n}`, url: `pu${n}`, isDraft: n === 8, author })
    const d = await detailOf(repoWith({ pullRequests: { totalCount: 7, nodes: [node(9, { login: 'octocat' }), node(8, null), node(7, { login: 'x' })] } }))
    expect(d.openPrs).toBe(7)
    expect(d.prs[0]).toEqual({ number: 9, title: 'pr9', url: 'pu9', isDraft: false, author: 'octocat' })
    expect(d.prs[1]).toMatchObject({ number: 8, isDraft: true, author: null })
    expect(d.prs).toHaveLength(3)
  })

  it('requests 5 newest PRs and 3 last journal comments', async () => {
    const queries: string[] = []
    const app = makeApp((q) => { queries.push(q); return { stdout: JSON.stringify(repoWith({})), code: 0 } })
    await get(app, `/api/projects/${await idOf(app, 'gh')}/detail`)
    expect(queries[0]).toContain('pullRequests(states: OPEN, first: 5, orderBy: {field: CREATED_AT, direction: DESC})')
    expect(queries[0]).toContain('comments(last: 3)')
  })

  it('journal.sessions newest first, with createdAt', async () => {
    const c = (day: number) => ({ body: `## Session 2026-12-0${day}
**Fait :** f${day}`, url: `c${day}`, createdAt: `2026-12-0${day}T09:00:00Z` })
    const d = await detailOf(repoWith({ journal: { nodes: [{ number: 9, url: 'ju', comments: { nodes: [c(1), c(2), c(3)] } }] } }))
    expect(d.journal!.sessions.map((s) => s.createdAt)).toEqual(['2026-12-03T09:00:00Z', '2026-12-02T09:00:00Z', '2026-12-01T09:00:00Z'])
    expect(d.journal!.sessions[0]).toMatchObject({ date: '2026-12-03', fait: 'f3', url: 'c3' })
  })

  it('journal issue without comments: empty sessions; no journal: null', async () => {
    const d = await detailOf(repoWith({ journal: { nodes: [{ number: 9, url: 'ju', comments: { nodes: [] } }] } }))
    expect(d.journal).toEqual({ number: 9, url: 'ju', sessions: [] })
    expect((await detailOf(repoWith({}))).journal).toBeNull()
  })

  it('la requête du détail filtre les idées sur les deux jeux de labels', async () => {
    const queries: string[] = []
    const app = makeApp((q) => {
      queries.push(q)
      return { stdout: JSON.stringify({ data: { repository: { milestones: { nodes: [] }, ideas: { nodes: [] }, bugs: { totalCount: 0 }, pullRequests: { totalCount: 0, nodes: [] }, journal: { nodes: [] }, label: null } } }), code: 0 }
    })
    await get(app, `/api/projects/${await idOf(app, 'gh')}/detail`)
    expect(queries.some((q) => q.includes('labels: ["idée", "idea"]'))).toBe(true)
  })

  it('gh en échec : 502 sur le détail, /api/projects reste 200', async () => {
    const app = makeApp(() => ({ stdout: '', stderr: 'offline', code: 1 }))
    const id = await idOf(app, 'gh')
    const res = await get(app, `/api/projects/${id}/detail`)
    expect(res.status).toBe(502)
    expect(await res.json()).toMatchObject({ code: 'githubUnreachable' })
    expect((await get(app, '/api/projects')).status).toBe(200)
  })

  it('sans remote : detail null ; id inconnu : 404', async () => {
    const app = makeApp(() => ({ stdout: '', stderr: 'jamais appelé', code: 1 }))
    const res = await get(app, `/api/projects/${await idOf(app, 'local')}/detail`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ detail: null, reason: 'pas-de-depot-github' })
    expect((await get(app, '/api/projects/inconnu/detail')).status).toBe(404)
  })

  it('id connu sans GET /api/projects préalable (rescan)', async () => {
    const app = makeApp(() => ({ stdout: '', stderr: '', code: 1 }))
    const { projectId } = await import('../server/projects/scan.js')
    const res = await get(app, `/api/projects/${projectId(join(root, 'local'))}/detail`)
    expect(res.status).toBe(200)
  })
})

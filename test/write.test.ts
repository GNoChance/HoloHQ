import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server/app.js'
import { clearCaches } from '../server/cache.js'
import { TEST_CONFIG as DEFAULTS, TEST_SETUP } from './helpers/config.js'
import type { Run } from '../server/exec.js'
import { LABEL_SETS } from '../shared/labels.js'
import { repoLabelSet } from '../server/github/labels.js'
import { addToSprint, createIdea, createJournal, createSprint, ensureConvention, setIdeaLabels } from '../server/github/write.js'

const repo = { owner: 'octocat', name: 'x' }
const ok = (stdout = '') => ({ stdout, stderr: '', code: 0 })

interface Opts { labels?: string[]; issueLabels?: string[]; milestones?: unknown[]; journalIssues?: unknown[] }
const recorder = (o: Opts = {}) => {
  const calls: string[][] = []
  const run: Run = async (cmd, args) => {
    if (cmd === 'git') {
      if (args.includes('remote')) return args[1].endsWith('gh') ? ok('https://github.com/octocat/x.git\n') : { stdout: '', stderr: '', code: 2 }
      return ok('## main\n')
    }
    calls.push(args)
    const [a, b] = args
    if (a === 'label' && b === 'list') return ok(JSON.stringify((o.labels ?? []).map((name) => ({ name }))))
    if (a === 'issue' && b === 'create') return ok('https://github.com/octocat/x/issues/7\n')
    if (a === 'issue' && b === 'view') return ok(JSON.stringify({ id: 'NODE7', labels: (o.issueLabels ?? []).map((name) => ({ name })) }))
    if (a === 'issue' && b === 'list') return ok(JSON.stringify(o.journalIssues ?? []))
    if (a === 'api' && b === 'graphql') return ok(JSON.stringify({ data: { pinIssue: { issue: { number: 7 } } } }))
    if (a === 'api' && args.includes('-f')) return ok(JSON.stringify({ number: 2, title: 'S1', due_on: '2026-12-31T23:59:59Z', created_at: '2026-12-01T00:00:00Z', open_issues: 0, closed_issues: 0 }))
    if (a === 'api') return ok(JSON.stringify(o.milestones ?? []))
    return ok()
  }
  return { run, calls }
}
const has = (calls: string[][], ...parts: string[]) => calls.some((c) => parts.every((p) => c.includes(p)))

describe('écritures', () => {
  it('createIdea : labels assurés avant, puis issue create avec --label', async () => {
    const { run, calls } = recorder({ labels: ['idée'] })
    const issue = await createIdea(run, repo, LABEL_SETS.fr, { title: 'Blind test', theme: 'jeux', effort: 'M' })
    const iCreate = calls.findIndex((c) => c[0] === 'issue' && c[1] === 'create')
    const lCreates = calls.map((c, i) => (c[1] === 'create' && c[0] === 'label' ? i : -1)).filter((i) => i >= 0)
    expect(lCreates.length).toBe(2)
    expect(lCreates.every((i) => i < iCreate)).toBe(true)
    expect(calls[iCreate]).toContain('idée,thème:jeux,effort:M')
    expect(issue.number).toBe(7)
  })
  it('setIdeaLabels remplace effort:S par effort:L', async () => {
    const { run, calls } = recorder({ issueLabels: ['idée', 'effort:S'], labels: ['idée', 'effort:S'] })
    await setIdeaLabels(run, repo, LABEL_SETS.fr, 12, { effort: 'L' })
    const edit = calls.find((c) => c[0] === 'issue' && c[1] === 'edit')!
    expect(edit[edit.indexOf('--remove-label') + 1]).toBe('effort:S')
    expect(edit[edit.indexOf('--add-label') + 1]).toBe('effort:L')
  })
  it('dépôt français : createIdea écrit idée,thème:UI,impact:fort sans créer idea', async () => {
    const { run, calls } = recorder({ labels: ['idée', 'thème:Jeux'] })
    const set = await repoLabelSet(run, repo, 'en')
    expect(set.lang).toBe('fr')
    await createIdea(run, repo, set, { title: 'X', theme: 'UI', impact: 'high' })
    expect(calls.find((c) => c[0] === 'issue' && c[1] === 'create')).toContain('idée,thème:UI,impact:fort')
    expect(calls.filter((c) => c[0] === 'label' && c[1] === 'create').map((c) => c[2]).sort()).toEqual(['impact:fort', 'thème:UI'])
  })
  it('dépôt sans label, repli en : idea,theme:UI,impact:high et labels absents créés', async () => {
    const { run, calls } = recorder({ labels: [] })
    const set = await repoLabelSet(run, repo, 'en')
    await createIdea(run, repo, set, { title: 'X', theme: 'UI', impact: 'high' })
    expect(calls.find((c) => c[0] === 'issue' && c[1] === 'create')).toContain('idea,theme:UI,impact:high')
    expect(calls.filter((c) => c[0] === 'label' && c[1] === 'create').map((c) => c[2]).sort()).toEqual(['idea', 'impact:high', 'theme:UI'])
  })
  it('après création des labels, le jeu en cache suit le dépôt (pas de repli éternel)', async () => {
    const created: string[] = []
    const run: Run = async (_c, args) => {
      if (args[0] === 'label' && args[1] === 'list') return ok(JSON.stringify(created.map((name) => ({ name }))))
      if (args[0] === 'label' && args[1] === 'create') { created.push(args[2]); return ok() }
      if (args[0] === 'issue' && args[1] === 'create') return ok('https://github.com/octocat/x/issues/7\n')
      return ok()
    }
    expect((await repoLabelSet(run, repo, 'fr')).lang).toBe('fr')
    await createIdea(run, repo, LABEL_SETS.en, { title: 'X' })
    expect((await repoLabelSet(run, repo, 'fr')).lang).toBe('en')
  })
  it('repoLabelSet : lit gh label list --limit 1000 et met en cache (clé en minuscules)', async () => {
    const { run, calls } = recorder({ labels: ['Idea'] })
    expect((await repoLabelSet(run, repo, 'fr')).lang).toBe('en')
    await repoLabelSet(run, { owner: 'OctoCat', name: 'X' }, 'fr')
    const lists = calls.filter((c) => c[0] === 'label' && c[1] === 'list')
    expect(lists).toHaveLength(1)
    expect(lists[0]).toEqual(['label', 'list', '-R', 'octocat/x', '--json', 'name', '--limit', '1000'])
  })
  it('setIdeaLabels sur dépôt français : impact:faible remplacé par impact:fort', async () => {
    const { run, calls } = recorder({ issueLabels: ['idée', 'impact:faible'], labels: ['idée', 'impact:faible'] })
    await setIdeaLabels(run, repo, LABEL_SETS.fr, 12, { impact: 'high' })
    const edit = calls.find((c) => c[0] === 'issue' && c[1] === 'edit')!
    expect(edit[edit.indexOf('--remove-label') + 1]).toBe('impact:faible')
    expect(edit[edit.indexOf('--add-label') + 1]).toBe('impact:fort')
  })
  it('setIdeaLabels retire aussi les labels de l autre jeu (theme:, impact:*) pour ne jamais doubler', async () => {
    const { run, calls } = recorder({ issueLabels: ['idea', 'theme:Old', 'impact:low', 'impact:moyen'] })
    await setIdeaLabels(run, repo, LABEL_SETS.fr, 12, { theme: 'UI', impact: 'high' })
    const edit = calls.find((c) => c[0] === 'issue' && c[1] === 'edit')!
    const removed = edit.flatMap((a, i) => (a === '--remove-label' ? [edit[i + 1]] : [])).sort()
    expect(removed).toEqual(['impact:low', 'impact:moyen', 'theme:Old'])
  })
  it('setIdeaLabels ne retire que les six impacts connus, pas impact:security', async () => {
    const { run, calls } = recorder({ issueLabels: ['impact:faible', 'impact:security', 'bug'] })
    await setIdeaLabels(run, repo, LABEL_SETS.fr, 12, { impact: 'high' })
    const edit = calls.find((c) => c[0] === 'issue' && c[1] === 'edit')!
    expect(edit.flatMap((a, i) => (a === '--remove-label' ? [edit[i + 1]] : []))).toEqual(['impact:faible'])
    expect(edit.flatMap((a, i) => (a === '--add-label' ? [edit[i + 1]] : []))).toEqual(['impact:fort'])
  })
  it('detection et creation utilisent le meme --limit', async () => {
    const { run, calls } = recorder({ labels: [] })
    await createIdea(run, repo, await repoLabelSet(run, repo, 'en'), { title: 'X' })
    const limits = calls.filter((c) => c[0] === 'label' && c[1] === 'list').map((c) => c[c.indexOf('--limit') + 1])
    expect(limits).toHaveLength(2)
    expect(new Set(limits).size).toBe(1)
  })
  it('createJournal et ensureConvention suivent le jeu anglais', async () => {
    const { run, calls } = recorder()
    await createJournal(run, repo, LABEL_SETS.en)
    const c = calls.find((x) => x[0] === 'issue' && x[1] === 'create')!
    expect(c).toContain('📓 Session log')
    expect(c[c.indexOf('--body') + 1]).toContain('## Session YYYY-MM-DD')
    const b = recorder()
    await ensureConvention(b.run, repo, LABEL_SETS.en)
    const names = b.calls.filter((x) => x[0] === 'label' && x[1] === 'create').map((x) => x[2])
    expect(names).toEqual(expect.arrayContaining(['idea', 'impact:high', 'impact:medium', 'impact:low', 'journal']))
    expect(names).not.toContain('idée')
  })
  it('addToSprint et createSprint', async () => {
    const { run, calls } = recorder()
    await addToSprint(run, repo, 12, 'S1')
    expect(has(calls, 'edit', '--milestone', 'S1')).toBe(true)
    const m = await createSprint(run, repo, { title: 'S1', dueOn: '2026-12-31' })
    expect(has(calls, 'repos/octocat/x/milestones', 'due_on=2026-12-31T23:59:59Z')).toBe(true)
    expect(m).toMatchObject({ number: 2, title: 'S1' })
  })
  it('createJournal : label journal, issue puis pinIssue', async () => {
    const { run, calls } = recorder()
    const j = await createJournal(run, repo, LABEL_SETS.fr)
    expect(j.number).toBe(7)
    expect(has(calls, 'issue', 'create', '📓 Journal des sessions')).toBe(true)
    expect(calls.some((c) => c.some((p) => p.includes('pinIssue')))).toBe(true)
  })
  it('ensureConvention ne recrée pas un journal existant', async () => {
    const { run, calls } = recorder({ journalIssues: [{ number: 3, url: 'u' }] })
    await ensureConvention(run, repo, LABEL_SETS.fr)
    expect(has(calls, 'issue', 'create')).toBe(false)
  })
})

const root = await mkdtemp(join(tmpdir(), 'holohq-write-'))
afterAll(() => rm(root, { recursive: true, force: true }))
beforeEach(() => clearCaches())
await mkdir(join(root, 'gh', '.git'), { recursive: true })

const post = async (app: ReturnType<typeof createApp>, path: string, body: unknown) =>
  app.request(path, { method: 'POST', headers: { Host: 'localhost:4242', 'X-HoloHQ': '1', Origin: 'http://localhost:4242', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const mk = (o: Opts) => {
  const { run, calls } = recorder(o)
  const app = createApp({ setup: TEST_SETUP, config: { ...DEFAULTS, allowedOrigins: ['http://localhost:4242'], roots: [root], exclude: [] }, run, now: () => new Date(), spawnDetached: () => {} })
  return { app, calls }
}
const idOf = async (app: ReturnType<typeof createApp>) => {
  const list = (await (await app.request('/api/projects', { headers: { Host: 'localhost:4242' } })).json()) as Array<{ id: string; path: string }>
  return list.find((p) => p.path.endsWith('gh'))!.id
}

describe('routes d’écriture', () => {
  it('titres avec virgule, accent et guillemet passés tels quels à gh', async () => {
    const { app, calls } = mk({})
    const id = await idOf(app)
    const title = 'Blind test, version "rapide" été'
    expect((await post(app, `/api/projects/${id}/ideas`, { title })).status).toBe(200)
    expect(calls.find((c) => c[0] === 'issue' && c[1] === 'create')).toEqual(['issue', 'create', '-R', 'octocat/x', '--title', title, '--body', '', '--label', 'idea'])
    expect((await post(app, `/api/projects/${id}/sprints`, { title })).status).toBe(200)
    expect(calls.find((c) => c[0] === 'api' && c.includes('-f'))).toEqual(['api', 'repos/octocat/x/milestones', '-f', `title=${title}`])
  })
  it('sprint : labels standard assurés avant l’appel aux jalons', async () => {
    const m = [{ number: 1, title: 'S1', due_on: null, created_at: '2026-12-01T00:00:00Z', open_issues: 0, closed_issues: 0 }]
    const a = mk({ milestones: m })
    const id = await idOf(a.app)
    await post(a.app, `/api/projects/${id}/issues/12/sprint`, {})
    const iL = a.calls.findIndex((c) => c[0] === 'label' && c[1] === 'list')
    expect(iL).toBeGreaterThanOrEqual(0)
    expect(iL).toBeLessThan(a.calls.findIndex((c) => c[0] === 'api'))
    expect(a.calls.filter((c) => c[0] === 'label' && c[1] === 'create').length).toBe(9)
    const b = mk({})
    await post(b.app, `/api/projects/${await idOf(b.app)}/sprints`, { title: 'S' })
    expect(b.calls.findIndex((c) => c[0] === 'label' && c[1] === 'list')).toBeLessThan(b.calls.findIndex((c) => c[0] === 'api'))
  })
  it('thème avec virgule → 400', async () => {
    const { app } = mk({})
    expect((await post(app, `/api/projects/${await idOf(app)}/ideas`, { title: 'A', theme: 'a,b' })).status).toBe(400)
  })
  it('thème de plus de 44 caractères → 400, 44 accepté', async () => {
    const { app } = mk({})
    const id = await idOf(app)
    expect((await post(app, `/api/projects/${id}/ideas`, { title: 'A', theme: 'x'.repeat(45) })).status).toBe(400)
    expect((await post(app, `/api/projects/${id}/ideas`, { title: 'A', theme: 'x'.repeat(44) })).status).toBe(200)
  })
  it('POST /journal avec journal existant → 409', async () => {
    const { app } = mk({ journalIssues: [{ number: 3, url: 'u' }] })
    expect((await post(app, `/api/projects/${await idOf(app)}/journal`, {})).status).toBe(409)
  })
  it('POST /issues/12/sprint sans jalon ouvert → 409', async () => {
    const { app } = mk({ milestones: [] })
    const res = await post(app, `/api/projects/${await idOf(app)}/issues/12/sprint`, {})
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'noSprint' })
  })
  it('POST /issues/12/sprint avec jalon → edit --milestone', async () => {
    const { app, calls } = mk({ milestones: [{ number: 1, title: 'S1', due_on: null, created_at: '2026-12-01T00:00:00Z', open_issues: 0, closed_issues: 0 }] })
    const res = await post(app, `/api/projects/${await idOf(app)}/issues/12/sprint`, {})
    expect(res.status).toBe(200)
    expect(has(calls, 'edit', '--milestone', 'S1')).toBe(true)
  })
  it('POST /ideas crée l’idée ; titre vide → 400 ; projet inconnu → 404', async () => {
    const { app } = mk({})
    const id = await idOf(app)
    expect((await post(app, `/api/projects/${id}/ideas`, { title: 'A', theme: 'jeux' })).status).toBe(200)
    expect((await post(app, `/api/projects/${id}/ideas`, { title: '  ' })).status).toBe(400)
    expect((await post(app, `/api/projects/${id}/ideas`, { title: 'A', effort: 'XL' })).status).toBe(400)
    expect((await post(app, `/api/projects/nope/ideas`, { title: 'A' })).status).toBe(404)
  })
  it('POST /ideas : impact neutre accepté, « fort » refusé, dépôt français → impact:fort', async () => {
    const { app, calls } = mk({ labels: ['idée'] })
    const id = await idOf(app)
    expect((await post(app, `/api/projects/${id}/ideas`, { title: 'A', impact: 'fort' })).status).toBe(400)
    expect((await post(app, `/api/projects/${id}/issues/3/labels`, { impact: 'fort' })).status).toBe(400)
    expect((await post(app, `/api/projects/${id}/ideas`, { title: 'A', impact: 'high' })).status).toBe(200)
    expect(calls.find((c) => c[0] === 'issue' && c[1] === 'create')).toContain('idée,impact:fort')
  })
  it('POST /sprints et /journal', async () => {
    const { app } = mk({})
    const id = await idOf(app)
    expect((await post(app, `/api/projects/${id}/sprints`, { title: 'S1', dueOn: '2026-12-31' })).status).toBe(200)
    expect((await post(app, `/api/projects/${id}/sprints`, { title: 'S1', dueOn: 'demain' })).status).toBe(400)
    expect((await post(app, `/api/projects/${id}/journal`, {})).status).toBe(200)
  })
})

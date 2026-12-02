import { beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp, type Deps } from '../server/app.js'
import { clearCaches } from '../server/cache.js'
import { TEST_CONFIG as DEFAULTS, TEST_SETUP } from './helpers/config.js'
import type { Run } from '../server/exec.js'
import { isValidNewProjectName, suggestRepoName } from '../server/actions/newProject.js'

const ok = (stdout = '') => ({ stdout, stderr: '', code: 0 })
const fail = { stdout: '', stderr: 'nope', code: 1 }

interface Opts { origin?: boolean; repoExists?: boolean; launchHost?: Deps['launchHost']; owner?: string | null; setupFile?: string }
const make = (root: string, o: Opts = {}) => {
  const calls: Array<{ cmd: string; args: string[]; cwd?: string }> = []
  const spawned: Array<{ cmd: string; args: string[] }> = []
  const run: Run = async (cmd, args, opts) => {
    calls.push({ cmd, args, cwd: opts?.cwd })
    if (cmd === 'git' && args.includes('remote')) return o.origin ? ok('https://github.com/octocat/x.git\n') : fail
    if (cmd === 'gh' && args[0] === 'repo' && args[1] === 'view') return o.repoExists ? ok('{}') : fail
    if (cmd === 'gh' && args[0] === 'label') return ok('[]')
    if (cmd === 'gh' && args[0] === 'issue' && args[1] === 'list') return ok('[]')
    if (cmd === 'gh' && args[0] === 'issue' && args[1] === 'create') return ok('https://github.com/octocat/x/issues/1\n')
    if (cmd === 'gh' && args[0] === 'api') return ok('{"data":{"pinIssue":{"issue":{"number":1}}}}')
    return ok()
  }
  const deps: Deps = { setup: o.setupFile ? { ...TEST_SETUP, file: o.setupFile } : TEST_SETUP,
    config: { ...DEFAULTS, owner: o.owner === undefined ? DEFAULTS.owner : o.owner, projectsRoot: root, allowedOrigins: ['http://localhost:4242'], roots: [root], exclude: [] },
    run, now: () => new Date('2026-12-01T10:00:00Z'), spawnDetached: (cmd, args) => { spawned.push({ cmd, args }) },
    launchHost: o.launchHost ?? { platform: 'win32', env: {}, has: () => true },
  }
  const app = createApp(deps)
  return { app, calls, spawned, deps }
}
const post = (app: ReturnType<typeof createApp>, path: string, body: unknown) =>
  app.request(path, { method: 'POST', headers: { Host: 'localhost:4242', 'X-HoloHQ': '1', Origin: 'http://localhost:4242', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

let root: string
beforeEach(async () => { clearCaches(); root = await mkdtemp(join(tmpdir(), 'holohq-act-')) })

describe('noms', () => {
  it('isValidNewProjectName', () => {
    expect(isValidNewProjectName('mon-jeu')).toBe(true)
    for (const n of ['Mon Jeu', '-x', 'a'.repeat(64), '../x', '']) expect(isValidNewProjectName(n)).toBe(false)
  })
  it('suggestRepoName', () => {
    expect(suggestRepoName('My Project')).toBe('My-Project')
    expect(suggestRepoName('My_App')).toBe('My_App')
    expect(suggestRepoName('Café de Léa')).toBe('Cafe-de-Lea')
  })
})

describe('nouveau projet', () => {
  it('crée dossier, commit, dépôt privé, convention, lancement', async () => {
    const { app, calls, spawned } = make(root)
    const r = await post(app, '/api/new-project', { name: 'test-qg' })
    expect(r.status).toBe(201)
    const p = (await r.json()) as { name: string; path: string; repo: { owner: string; name: string } }
    expect(p.name).toBe('test-qg')
    expect(p.repo).toEqual({ owner: 'octocat', name: 'test-qg' })
    expect(await readFile(join(root, 'test-qg', 'CLAUDE.md'), 'utf8')).toContain('test-qg')
    expect(await readFile(join(root, 'test-qg', 'README.md'), 'utf8')).not.toContain('{{name}}')
    const seq = calls.map((c) => `${c.cmd} ${c.args.slice(0, 2).join(' ')}`)
    const idx = (s: string) => seq.findIndex((x) => x.startsWith(s))
    expect(idx('git init')).toBeGreaterThanOrEqual(0)
    expect(idx('git init')).toBeLessThan(idx('git add'))
    expect(idx('git add')).toBeLessThan(idx('git commit'))
    expect(idx('git commit')).toBeLessThan(idx('gh repo create'))
    const create = calls.find((c) => c.args[0] === 'repo' && c.args[1] === 'create')!
    expect(create.args).toContain('octocat/test-qg')
    expect(create.args).toContain('--private')
    expect(create.args).not.toContain('--public')
    expect(create.args).toContain('--push')
    expect(calls.some((c) => c.args[0] === 'label')).toBe(true)
    expect(spawned).toEqual([{ cmd: 'wt.exe', args: ['-d', join(root, 'test-qg'), 'cmd.exe', '/k', 'set', 'NoDefaultCurrentDirectoryInExePath=1&&', 'claude', '/holohq:kickoff'] }])
    expect(p).not.toHaveProperty('launchError')
  })
  it('template anglais : kickoff configuré et sections anglaises', async () => {
    const { app, deps, calls } = make(root)
    deps.config = { ...deps.config, language: 'en', skills: { ...deps.config.skills, kickoff: 'holohq:kickoff' } }
    expect((await post(app, '/api/new-project', { name: 'en-proj' })).status).toBe(201)
    const md = await readFile(join(root, 'en-proj', 'CLAUDE.md'), 'utf8')
    expect(md).toContain('to be completed by /holohq:kickoff')
    expect(md).toContain('## Commands')
    expect(md).toContain('Started on 2026-12-01')
    expect(md).not.toMatch(/\{\{|demarrage/)
    expect(await readFile(join(root, 'en-proj', 'README.md'), 'utf8')).toContain('Started on 2026-12-01')
    expect(calls.find((c) => c.cmd === 'git' && c.args[0] === 'commit')?.args).toEqual(['commit', '-m', 'chore: initial commit'])
  })
  it('template français : kickoff configuré', async () => {
    const { app, deps, calls } = make(root)
    deps.config = { ...deps.config, language: 'fr', skills: { ...deps.config.skills, kickoff: 'demarrage' } }
    expect((await post(app, '/api/new-project', { name: 'fr-proj' })).status).toBe(201)
    const md = await readFile(join(root, 'fr-proj', 'CLAUDE.md'), 'utf8')
    expect(md).toContain('à compléter par /demarrage')
    expect(md).toContain('## Commandes')
    expect(await readFile(join(root, 'fr-proj', 'README.md'), 'utf8')).toContain('Projet démarré le 2026-12-01')
    expect(calls.find((c) => c.cmd === 'git' && c.args[0] === 'commit')?.args).toEqual(['commit', '-m', 'chore: démarrage du projet'])
  })
  it('terminal impossible à ouvrir : projet créé (201) avec launchError, rien de lancé', async () => {
    const { app, spawned } = make(root, { launchHost: { platform: 'linux', env: {}, has: () => false } })
    const r = await post(app, '/api/new-project', { name: 'sans-terminal' })
    expect(r.status).toBe(201)
    const p = (await r.json()) as { name: string; launchError?: { code: string } }
    expect(p.name).toBe('sans-terminal')
    expect(p.launchError).toMatchObject({ code: 'noTerminal' })
    expect(spawned).toEqual([])
  })
  it('--public si demandé', async () => {
    const { app, calls } = make(root)
    await post(app, '/api/new-project', { name: 'pub', isPublic: true })
    expect(calls.find((c) => c.args[1] === 'create')!.args).toContain('--public')
  })
  it('nom invalide : 400 et aucun appel', async () => {
    const { app, calls, spawned } = make(root)
    expect((await post(app, '/api/new-project', { name: 'Test' })).status).toBe(400)
    expect(calls).toHaveLength(0)
    expect(spawned).toHaveLength(0)
  })
  it('dossier existant : 409 ; dépôt existant : 409', async () => {
    await mkdir(join(root, 'dej'))
    const a = make(root)
    expect((await post(a.app, '/api/new-project', { name: 'dej' })).status).toBe(409)
    expect(a.calls).toHaveLength(0)
    const b = make(root, { repoExists: true })
    expect((await post(b.app, '/api/new-project', { name: 'autre' })).status).toBe(409)
    await expect(stat(join(root, 'autre'))).rejects.toThrow()
    expect(b.spawned).toHaveLength(0)
  })
})

describe('cloner', () => {
  it('appelle gh repo clone vers projectsRoot', async () => {
    const { app, calls } = make(root)
    const r = await post(app, '/api/remotes/HelloWorld/clone', {})
    expect(r.status).toBe(201)
    expect(calls.find((c) => c.args[1] === 'clone')!.args).toEqual(['repo', 'clone', 'octocat/HelloWorld', join(root, 'HelloWorld')])
  })
  it('dossier existant : 409, aucun clone', async () => {
    await mkdir(join(root, 'HelloWorld'))
    const { app, calls } = make(root)
    expect((await post(app, '/api/remotes/HelloWorld/clone', {})).status).toBe(409)
    expect(calls).toHaveLength(0)
  })
  it('nom invalide : 400', async () => {
    const { app, calls } = make(root)
    expect((await post(app, '/api/remotes/..%2Fx/clone', {})).status).toBe(400)
    expect(calls).toHaveLength(0)
  })
})

describe('publier', () => {
  const setup = async (o: Opts) => {
    await mkdir(join(root, 'proj', '.git'), { recursive: true })
    const m = make(root, o)
    const list = (await (await m.app.request('/api/projects', { headers: { Host: 'localhost:4242' } })).json()) as Array<{ id: string; path: string }>
    m.calls.length = 0
    return { ...m, id: list.find((p) => p.path === join(root, 'proj'))!.id }
  }
  it('crée le dépôt privé puis la convention', async () => {
    const { app, calls, id } = await setup({})
    const r = await post(app, `/api/projects/${id}/publish`, { repoName: 'proj' })
    expect(r.status).toBe(200)
    const c = calls.find((x) => x.args[1] === 'create')!
    expect(c.args).toEqual(['repo', 'create', 'octocat/proj', '--private', '--source', join(root, 'proj'), '--remote', 'origin', '--push'])
    expect(calls.some((x) => x.args[0] === 'label')).toBe(true)
  })
  it('après publication, le détail ne dit plus « pas de dépôt »', async () => {
    const { app, id } = await setup({})
    const before = (await (await app.request(`/api/projects/${id}/detail`, { headers: { Host: 'localhost:4242' } })).json()) as { reason?: string }
    expect(before.reason).toBe('pas-de-depot-github')
    expect((await post(app, `/api/projects/${id}/publish`, { repoName: 'proj' })).status).toBe(200)
    const after = (await (await app.request(`/api/projects/${id}/detail`, { headers: { Host: 'localhost:4242' } })).json()) as { reason?: string }
    expect(after.reason).toBeUndefined()
  })
  it('origin existant : 409, pas de create', async () => {
    const { app, calls, id } = await setup({ origin: true })
    expect((await post(app, `/api/projects/${id}/publish`, { repoName: 'proj' })).status).toBe(409)
    expect(calls.some((x) => x.args[1] === 'create')).toBe(false)
  })
  it('id inconnu 404, nom invalide 400', async () => {
    const { app, id } = await setup({})
    expect((await post(app, '/api/projects/zzz/publish', { repoName: 'x' })).status).toBe(404)
    expect((await post(app, `/api/projects/${id}/publish`, { repoName: 'a b' })).status).toBe(400)
  })
})

describe('config relue à chaque requête', () => {
  it('compte détecté après createApp : le clonage et le nouveau projet l’utilisent', async () => {
    const { app, calls, deps } = make(root, { owner: null })
    expect((await post(app, '/api/remotes/my-app/clone', {})).status).toBe(409)
    expect((await post(app, '/api/new-project', { name: 'demo' })).status).toBe(409)
    deps.config.owner = 'octocat' // comme server/index.ts après detectOwner
    expect((await post(app, '/api/remotes/my-app/clone', {})).status).toBe(201)
    expect(calls.find((c) => c.args[1] === 'clone')!.args).toEqual(['repo', 'clone', 'octocat/my-app', join(root, 'my-app')])
    expect((await post(app, '/api/new-project', { name: 'demo' })).status).toBe(201)
    expect(calls.find((c) => c.args[1] === 'create')!.args).toContain('octocat/demo')
  })
  it('POST /api/config : compte et dossier des nouveaux projets pris en compte sans redémarrer', async () => {
    const rootB = await mkdtemp(join(tmpdir(), 'holohq-act-b-'))
    const { app, calls } = make(root, { owner: null, setupFile: join(rootB, 'config.json') })
    expect((await post(app, '/api/config', { projectsRoot: rootB, roots: [root, rootB], language: 'en', owner: 'octocat' })).status).toBe(200)
    expect((await post(app, '/api/remotes/my-app/clone', {})).status).toBe(201)
    expect(calls.find((c) => c.args[1] === 'clone')!.args).toEqual(['repo', 'clone', 'octocat/my-app', join(rootB, 'my-app')])
    expect((await post(app, '/api/new-project', { name: 'demo' })).status).toBe(201)
    expect((await stat(join(rootB, 'demo'))).isDirectory()).toBe(true)
  })
  it('POST /api/config : un projet d’un dossier retiré ne se résout plus', async () => {
    const rootB = await mkdtemp(join(tmpdir(), 'holohq-act-b-'))
    await mkdir(join(root, 'proj', '.git'), { recursive: true })
    const { app } = make(root, { setupFile: join(rootB, 'config.json') })
    const get = (path: string) => app.request(path, { headers: { Host: 'localhost:4242' } })
    const list = (await (await get('/api/projects')).json()) as Array<{ id: string; path: string }>
    const id = list.find((p) => p.path === join(root, 'proj'))!.id
    expect((await get(`/api/projects/${id}/commits`)).status).toBe(200)
    expect((await post(app, '/api/config', { projectsRoot: rootB, roots: [rootB], language: 'en' })).status).toBe(200)
    expect((await get(`/api/projects/${id}/commits`)).status).toBe(404)
  })
})

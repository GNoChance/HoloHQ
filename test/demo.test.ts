import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../server/app.js'
import { clearCaches } from '../server/cache.js'
import { demoConfig } from '../server/demo/config.js'
import { demoDeps } from '../server/demo/deps.js'
import { demoRun } from '../server/demo/run.js'
import { demoScan } from '../server/demo/scan.js'
import { preloadAll } from '../server/preload.js'
import { startToolsDetection } from '../server/routes/setup.js'
import type { ProjectWithGit } from '../server/routes/projects.js'
import { detectOwner, detectTools } from '../server/setup/tools.js'
import type { ConfigInfo, HomeData, ProjectDetail, Quadrant, SkillInfo } from '../shared/types.js'
import { ApiError } from '../web/src/api'
import { DemoBanner } from '../web/src/components/DemoBanner'
import { en } from '../web/src/i18n/en'
import { errorText } from '../web/src/i18n/errorText'
import { fr } from '../web/src/i18n/fr'
import { I18nProvider } from '../web/src/i18n/I18n'
import { translate, type Dict } from '../web/src/i18n/translate'
import { TEST_CONFIG, TEST_SETUP } from './helpers/config.js'

const HEADERS = { Host: 'localhost:4243' }
const POST_HEADERS = { ...HEADERS, 'X-HoloHQ': '1', Origin: 'http://localhost:4243', 'Content-Type': 'application/json' }

beforeEach(() => clearCaches())

function demoApp(now?: () => Date) {
  const deps = demoDeps({ lang: 'en', now })
  const spawn = vi.fn()
  deps.spawnDetached = spawn
  const app = createApp(deps)
  const get = async <T = unknown>(path: string): Promise<{ status: number; body: T }> => {
    const res = await app.request(path, { headers: HEADERS })
    return { status: res.status, body: (await res.json()) as T }
  }
  return { deps, app, spawn, get }
}

const nonEmpty = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : v !== null && typeof v === 'object' && Object.keys(v).length > 0)

describe('mode démo : routes en lecture', () => {
  it('chaque route GET de l’interface répond 200 avec du contenu, sans commande imprévue', async () => {
    const { deps, get } = demoApp()
    for (const path of ['/api/health', '/api/config', '/api/config?refresh=1', '/api/home', '/api/projects', '/api/remotes', '/api/remotes?all=1']) {
      const r = await get(path)
      expect(r.status, path).toBe(200)
      expect(nonEmpty(r.body), path).toBe(true)
    }
    const projects = (await get<ProjectWithGit[]>('/api/projects')).body
    expect(projects).toHaveLength(12)
    for (const p of projects) {
      expect('error' in p.git, p.name).toBe(false)
      for (const sub of ['detail', 'skills', 'commits']) {
        const r = await get(`/api/projects/${p.id}/${sub}`)
        expect(r.status, `${p.name}/${sub}`).toBe(200)
        expect(nonEmpty(r.body), `${p.name}/${sub}`).toBe(true)
      }
    }
    // Effets de bord du démarrage : préchargement et détection des outils passent aussi par le faux run.
    await preloadAll(deps)
    await startToolsDetection(deps)
    expect(deps.run.misses).toEqual([])
  })

  it('outils détectés comme installés, compte fictif', async () => {
    const run = demoRun(() => new Date())
    expect(await detectTools(run, 'win32')).toEqual({ git: true, gh: true, ghAuth: true, claude: true })
    expect(await detectTools(run, 'linux')).toEqual({ git: true, gh: true, ghAuth: true, claude: true })
    expect(await detectOwner(run)).toBe('holohq-demo')
    expect(run.misses).toEqual([])
  })

  it('skills : skills du plugin et skills fictifs du projet, sans lire le disque', async () => {
    const { get } = demoApp()
    const projects = (await get<ProjectWithGit[]>('/api/projects')).body
    for (const p of projects) {
      const skills = (await get<SkillInfo[]>(`/api/projects/${p.id}/skills`)).body
      expect(skills.map((s) => s.name)).toEqual(expect.arrayContaining(['holohq:catch-up', 'holohq:wrap-up', 'holohq:kickoff']))
    }
    const all = await Promise.all(projects.map(async (p) => (await get<SkillInfo[]>(`/api/projects/${p.id}/skills`)).body))
    expect(all.flat().some((s) => s.scope === 'projet')).toBe(true)
  })
})

describe('mode démo : contenu de l’accueil', () => {
  // Deux dates éloignées : les niveaux restent justes quel que soit le jour du tournage.
  for (const when of [new Date(), new Date('2031-07-14T09:30:00Z')]) {
    it(`orbites, journal, jalon, idées et PR (${when.toISOString().slice(0, 10)})`, async () => {
      const { deps, get } = demoApp(() => when)
      const home = (await get<HomeData>('/api/home')).body
      expect(home.github).toBe('ok')
      for (const tier of ['actif', 'recent', 'veille'] as const) expect(home.projects.some((p) => p.tier === tier), tier).toBe(true)
      expect(home.resume?.hasJournal).toBe(true)
      expect(home.deadlines.length).toBeGreaterThan(0)
      expect(home.projects.some((p) => p.openPrs > 0)).toBe(true)
      expect(home.todo.length).toBeGreaterThan(0)

      const quadrants = new Set<Quadrant>()
      for (const p of home.projects) {
        const d = (await get<ProjectDetail | { detail: null }>(`/api/projects/${p.id}/detail`)).body
        if ('ideas' in d) d.ideas.forEach((i) => quadrants.add(i.quadrant))
      }
      for (const q of ['tout-de-suite', 'gros-chantiers', 'bonus', 'a-oublier'] as const) expect(quadrants.has(q), q).toBe(true)
      expect(deps.run.misses).toEqual([])
    })
  }

  it('quelques projets sans dépôt GitHub, 2 à 5 PR ouvertes au total', async () => {
    const projects = await demoScan()
    expect(projects.filter((p) => p.repo === null).length).toBeGreaterThan(0)
    expect(projects.every((p) => p.repo === null || p.repo.owner === 'holohq-demo')).toBe(true)
    const { get } = demoApp()
    const remotes = (await get<Array<{ openPrs: number }>>('/api/remotes?all=1')).body
    const prs = remotes.reduce((n, r) => n + r.openPrs, 0)
    expect(prs).toBeGreaterThanOrEqual(2)
    expect(prs).toBeLessThanOrEqual(5)
  })
})

describe('mode démo : détail GitHub', () => {
  it('demo detail has prs and sessions', async () => {
    const { get } = demoApp()
    const projects = (await get<ProjectWithGit[]>('/api/projects')).body
    let withPrs = 0
    let withSessions = 0
    for (const p of projects) {
      const d = (await get<ProjectDetail | { detail: null }>(`/api/projects/${p.id}/detail`)).body
      if (!('prs' in d)) continue
      expect(d.prs.length).toBe(Math.min(d.openPrs, 5))
      for (const pr of d.prs) expect(pr).toMatchObject({ number: expect.any(Number), title: expect.any(String), isDraft: expect.any(Boolean) })
      if (d.prs.length) withPrs++
      if (d.journal && d.journal.sessions.length) {
        withSessions++
        const times = d.journal.sessions.map((s) => Date.parse(s.createdAt))
        expect(times.every((t) => !Number.isNaN(t))).toBe(true)
        expect([...times].sort((a, b) => b - a)).toEqual(times)
      }
    }
    expect(withPrs).toBeGreaterThan(0)
    expect(withSessions).toBeGreaterThan(0)
  })
})

describe('mode démo : conversations et commits', () => {
  it('demo conversations are listed', async () => {
    const { get } = demoApp()
    const projects = (await get<ProjectWithGit[]>('/api/projects')).body
    const counts = await Promise.all(projects.map(async (p) => (await get<{ readable: boolean; items: Array<{ active: boolean }> }>(`/api/projects/${p.id}/conversations`)).body))
    const withTwo = counts.filter((c) => c.readable && c.items.length === 2)
    expect(withTwo.length).toBeGreaterThanOrEqual(1)
    expect(withTwo.every((c) => c.items.every((i) => !i.active))).toBe(true)
  })
  it('unpushed commits match each project ahead', async () => {
    const { get } = demoApp()
    for (const p of (await get<ProjectWithGit[]>('/api/projects')).body) {
      const commits = (await get<Array<{ unpushed: boolean | null }>>(`/api/projects/${p.id}/commits`)).body
      const ahead = 'ahead' in p.git ? p.git.ahead : null
      if (!p.repo) expect(commits.every((c) => c.unpushed === null), p.name).toBe(true)
      else expect(commits.filter((c) => c.unpushed).length, p.name).toBe(Math.min(ahead ?? commits.length, commits.length))
    }
  })
  it('demo launch of a resume is still 403', async () => {
    const { app, get } = demoApp()
    const id = (await get<ProjectWithGit[]>('/api/projects')).body[0].id
    for (const body of [{ resume: 'b7e4d608-12a9-4c35-8f7b-0d93a6c2e514' }, { continue: true }, { newSkill: true }]) {
      expect((await app.request(`/api/projects/${id}/launch`, { method: 'POST', headers: POST_HEADERS, body: JSON.stringify(body) })).status).toBe(403)
    }
  })
})

describe('mode démo : écritures bloquées', () => {
  it('tout POST sauf /api/refresh répond 403 demoMode ; spawnDetached jamais appelé', async () => {
    const { app, spawn, get } = demoApp()
    const id = (await get<ProjectWithGit[]>('/api/projects')).body.find((p) => p.repo)!.id
    const posts: Array<[string, unknown]> = [
      ['/api/config', { projectsRoot: '/demo', roots: ['/demo'], language: 'en' }],
      [`/api/projects/${id}/launch`, { skill: 'holohq:catch-up' }],
      [`/api/projects/${id}/open-vscode`, {}],
      [`/api/projects/${id}/ideas`, { title: 'x' }],
      [`/api/projects/${id}/issues/1/labels`, { effort: 'S' }],
      [`/api/projects/${id}/issues/1/sprint`, {}],
      [`/api/projects/${id}/sprints`, { title: 'x' }],
      [`/api/projects/${id}/journal`, {}],
      ['/api/new-project', { name: 'x', isPublic: false }],
      ['/api/remotes/comet-docs/clone', {}],
      [`/api/projects/${id}/publish`, { repoName: 'x' }],
      ['/api/autostart', { enabled: true }],
    ]
    for (const [path, body] of posts) {
      const res = await app.request(path, { method: 'POST', headers: POST_HEADERS, body: JSON.stringify(body) })
      expect(res.status, path).toBe(403)
      expect(await res.json(), path).toMatchObject({ code: 'demoMode', error: 'Demo mode: this action is disabled.' })
    }
    for (const method of ['PUT', 'DELETE', 'PATCH']) {
      const res = await app.request('/api/config', { method, headers: POST_HEADERS, body: '{}' })
      expect(res.status, method).toBe(403)
    }
    const refresh = await app.request('/api/refresh', { method: 'POST', headers: POST_HEADERS })
    expect(refresh.status).toBe(200)
    expect(spawn).not.toHaveBeenCalled()
  })

  it('la garde Host passe avant le blocage de la démo', async () => {
    const { app } = demoApp()
    const res = await app.request('/api/config', { method: 'POST', headers: { ...POST_HEADERS, Host: 'evil.test' }, body: '{}' })
    expect(await res.json()).toMatchObject({ code: 'hostRefused' })
  })
})

describe('mode démo : commandes imprévues', () => {
  it('claude --version répond ; rm -rf / échoue et est noté', async () => {
    const run = demoRun(() => new Date())
    const v = await run('claude', ['--version'])
    expect(v.code).toBe(0)
    expect(v.stdout.trim()).not.toBe('')
    expect(run.misses).toEqual([])
    const rm = await run('rm', ['-rf', '/'])
    expect(rm.code).toBe(1)
    expect(run.misses).toEqual(['rm -rf /'])
  })

  it('git sur un dossier hors démo : noté comme imprévu', async () => {
    const run = demoRun(() => new Date())
    expect((await run('git', ['-C', '/home/ada/real', 'status', '--porcelain=v1', '--branch'])).code).toBe(1)
    expect(run.misses).toHaveLength(1)
  })

  // Ligne d'import d'une valeur depuis exec (les `import type` sont effacés à la compilation).
  const VALUE_IMPORT_OF_EXEC = /^import\s+(?!type\b)[^\n]*from\s+['"]\.\.\/exec(?:\.js)?['"]/m
  it('le motif reconnaît un import du vrai run, pas un import de type', () => {
    expect("import { run } from '../exec.js'").toMatch(VALUE_IMPORT_OF_EXEC)
    expect("import type { Run } from '../exec.js'").not.toMatch(VALUE_IMPORT_OF_EXEC)
  })
  it('aucun fichier de server/demo n’importe child_process ni le vrai run', () => {
    const dir = join(import.meta.dirname, '..', 'server', 'demo')
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts'))
    expect(files.length).toBeGreaterThanOrEqual(4)
    for (const f of files) {
      const src = readFileSync(join(dir, f), 'utf8')
      expect(src, f).not.toMatch(/child_process/)
      expect(src, f).not.toMatch(VALUE_IMPORT_OF_EXEC)
    }
  })
})

describe('mode démo : config', () => {
  it('pas de premier lancement, demo: true, rien de la machine', async () => {
    const { get } = demoApp()
    const c = (await get<ConfigInfo>('/api/config')).body
    expect(c).toMatchObject({ firstRun: false, demo: true, configError: null, owner: 'holohq-demo', roots: ['/demo'], suggestedRoots: [] })
  })

  it('demoConfig : valeurs fixes, langue et labels selon --lang', () => {
    for (const lang of ['en', 'fr'] as const) {
      const c = demoConfig(lang)
      expect(c).toMatchObject({ owner: 'holohq-demo', roots: ['/demo'], projectsRoot: '/demo', port: 4243, language: lang, labelSet: lang })
      expect(c.skills).toEqual({ resume: 'holohq:catch-up', wrapUp: 'holohq:wrap-up', kickoff: 'holohq:kickoff' })
      expect(c.allowedOrigins).toEqual(['http://localhost:4243', 'http://127.0.0.1:4243'])
    }
    expect(demoConfig('en', 4250).allowedOrigins).toEqual(['http://localhost:4250', 'http://127.0.0.1:4250'])
  })

  it('/api/health indique le mode', async () => {
    const { get } = demoApp()
    expect((await get('/api/health')).body).toEqual({ ok: true, app: 'holohq', demo: true })
    const normal = createApp({ setup: TEST_SETUP, config: { ...TEST_CONFIG, allowedOrigins: [] }, run: async () => ({ stdout: '', stderr: '', code: 1 }), now: () => new Date(), spawnDetached: () => {} })
    const res = await normal.request('/api/health', { headers: { Host: 'localhost:4242' } })
    expect(await res.json()).toEqual({ ok: true, app: 'holohq', demo: false })
  })
})

describe('mode démo : interface', () => {
  const dicts = { en, fr } as Record<'en' | 'fr', Dict>
  it('bandeau DEMO / DÉMO, traduit', () => {
    for (const [lang, text] of [['en', 'DEMO'], ['fr', 'DÉMO']] as const) {
      const html = renderToStaticMarkup(createElement(I18nProvider, { lang, children: createElement(DemoBanner) }))
      expect(html).toContain(`>${text}<`)
      expect(html).toContain('class="demo-banner"')
    }
  })
  it('l’erreur demoMode passe par errorText, dans les deux langues', () => {
    const e = new ApiError('Demo mode: this action is disabled.', 403, 'demoMode')
    for (const [lang, text] of [['en', 'Demo mode: this action is disabled.'], ['fr', 'Mode démo : cette action est désactivée.']] as const) {
      const t = ((key: string, vars?: Record<string, string | number>) => translate(lang, dicts, key, vars)) as Parameters<typeof errorText>[1]
      expect(errorText(e, t)).toBe(text)
    }
  })
})

describe('mode démo : étage', () => {
  it('demo floor has all three states and changes over time', async () => {
    const { demoFloor } = await import('../server/demo/floor.js')
    const t = new Date('2026-12-03T10:00:00Z')
    for (const k of [0, 8000, 16000, 24000]) {
      const a = demoFloor(new Date(t.getTime() + k))
      expect(new Set(a.map((x) => x.state))).toEqual(new Set(['working', 'waiting', 'resting']))
      expect(a.length).toBeGreaterThanOrEqual(6)
    }
    const ids = (d: Date) => demoFloor(d).map((x) => x.id).sort().join()
    const t2 = new Date(t.getTime() + 16_000)
    expect(ids(t)).not.toBe(ids(t2))
    const { deps, get } = demoApp(() => t)
    const r = await get<{ agents: Array<{ projectId: string | null }>; readable: boolean }>('/api/floor')
    expect(r.status).toBe(200)
    expect(r.body.readable).toBe(true)
    expect(r.body.agents.some((a) => a.projectId !== null)).toBe(true)
    expect(r.body.agents.some((a) => a.projectId === null)).toBe(true)
    expect(deps.run.misses).toEqual([])
  })
})

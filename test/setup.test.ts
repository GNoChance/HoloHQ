import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp, type Deps } from '../server/app.js'
import { clearCaches } from '../server/cache.js'
import { defaultConfig, loadConfig, portFromEnv, validateConfigInput } from '../server/config.js'
import type { Run } from '../server/exec.js'
import { startToolsDetection } from '../server/routes/setup.js'
import { detectOwner, detectTools, suggestRoots } from '../server/setup/tools.js'

const ok = { stdout: '', stderr: '', code: 0 }
const HEADERS = { Host: 'localhost:4242' }
const POST_HEADERS = { ...HEADERS, 'X-HoloHQ': '1', Origin: 'http://localhost:4242', 'Content-Type': 'application/json' }
beforeEach(() => clearCaches())

describe('detectTools', () => {
  it('gh non connecté : gh vrai, ghAuth faux', async () => {
    const run: Run = async (cmd, args) => (cmd === 'gh' && args[0] === 'auth' ? { ...ok, code: 1 } : ok)
    expect(await detectTools(run)).toEqual({ git: true, gh: true, ghAuth: false, claude: true })
  })
  it('exécutable introuvable (exception) : faux', async () => {
    const run: Run = async (cmd) => {
      if (cmd === 'claude') throw new Error('ENOENT')
      return ok
    }
    expect((await detectTools(run, 'linux')).claude).toBe(false)
  })
})

describe('detectOwner', () => {
  it('lit le login et le trim', async () => {
    const run: Run = async () => ({ ...ok, stdout: 'octocat\n' })
    expect(await detectOwner(run)).toBe('octocat')
  })
  it('échec ou exception : null', async () => {
    expect(await detectOwner(async () => ({ ...ok, code: 1 }))).toBeNull()
    expect(
      await detectOwner(async () => {
        throw new Error('ENOENT')
      }),
    ).toBeNull()
    expect(await detectOwner(async () => ({ ...ok, stdout: '\n' }))).toBeNull()
  })
})

describe('suggestRoots', () => {
  it('garde ceux qui existent', () => {
    const exists = (p: string) => p === '/home/ada/code' || p === '/home/ada/src'
    expect(suggestRoots('/home/ada', exists)).toEqual(['/home/ada/code', '/home/ada/src'])
  })
})

describe('portFromEnv', () => {
  it('HOLOHQ_PORT valide, sinon null', () => {
    expect(portFromEnv({ HOLOHQ_PORT: '4250' })).toBe(4250)
    expect(portFromEnv({ HOLOHQ_PORT: 'abc' })).toBeNull()
    expect(portFromEnv({ HOLOHQ_PORT: '70000' })).toBeNull()
    expect(portFromEnv({})).toBeNull()
  })
})

describe('validateConfigInput', () => {
  const base = { projectsRoot: '/home/ada/code', roots: ['/home/ada/code'], language: 'en' }
  it('accepte le minimum et les champs optionnels', () => {
    expect(validateConfigInput(base)).toEqual({ ok: true, value: base })
    const full = validateConfigInput({ ...base, exclude: ['a'], labelSet: 'fr', editorCommand: 'vim', terminal: null, skills: { resume: 'a:b', wrapUp: 'c', kickoff: 'd' }, owner: 'octocat' })
    expect(full.ok).toBe(true)
  })
  it('refuse les entrées invalides', () => {
    const bads: unknown[] = [null, 'x', { ...base, language: 'de' }, { ...base, projectsRoot: '' }, { ...base, roots: 'a' }, { ...base, roots: [1] }, { ...base, owner: '-x' }, { ...base, skills: { resume: 'a b', wrapUp: 'c', kickoff: 'd' } }, { ...base, labelSet: 'de' }, { ...base, editorCommand: '' }]
    for (const bad of bads) expect(validateConfigInput(bad).ok).toBe(false)
  })
})

describe('loadConfig : valeurs invalides ignorées', () => {
  it('retombe sur le défaut pour un champ invalide', () => {
    const dir = mkdtempSync(join(tmpdir(), 'holohq-load-'))
    const file = join(dir, 'config.json')
    writeFileSync(file, JSON.stringify({ language: 'de', roots: 'x', port: 'abc', editorCommand: 'vim' }))
    const { config } = loadConfig(file, { home: '/home/ada', exists: () => false, locale: 'en-US' })
    const d = defaultConfig('/home/ada', () => false, 'en-US')
    expect(config.language).toBe(d.language)
    expect(config.roots).toEqual(d.roots)
    expect(config.port).toBe(4242)
    expect(config.editorCommand).toBe('vim')
  })
  it('port forcé par HOLOHQ_PORT (allowedOrigins inclus)', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'holohq-port-')), 'absent.json')
    const { config } = loadConfig(file, { home: '/home/ada', exists: () => false, locale: 'en-US', port: 4250 })
    expect(config.port).toBe(4250)
    expect(config.allowedOrigins).toContain('http://localhost:4250')
  })
})

function makeApp(opts: { ghDown?: boolean; firstRun?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'holohq-setup-'))
  const file = join(dir, 'sub', 'config.json')
  const run: Run = async (cmd, args) => {
    if (opts.ghDown && cmd === 'gh') return { ...ok, code: 1, stderr: 'not logged in' }
    if (cmd === 'gh' && args[0] === 'api') return { ...ok, stdout: 'octocat\n' }
    return ok
  }
  const config = { ...defaultConfig('/home/ada', () => false, 'en-US'), allowedOrigins: ['http://localhost:4242'] }
  const deps: Deps = { config, setup: { file, firstRun: opts.firstRun ?? true, configError: null }, run, now: () => new Date(), spawnDetached: () => {} }
  return { app: createApp(deps), deps, file }
}

describe('GET /api/config', () => {
  it('config absente : firstRun vrai, owner détecté', async () => {
    const { app } = makeApp()
    const res = await app.request('/api/config', { headers: HEADERS })
    expect(res.status).toBe(200)
    const d = (await res.json()) as Record<string, unknown>
    expect(d.firstRun).toBe(true)
    expect(d.owner).toBe('octocat')
    expect(d.tools).toEqual({ git: true, gh: true, ghAuth: true, claude: true })
    expect(d).toHaveProperty('suggestedRoots')
    expect(d).toHaveProperty('platform')
  })
  it('gh en échec : owner null, statut 200', async () => {
    const { app } = makeApp({ ghDown: true })
    const res = await app.request('/api/config', { headers: HEADERS })
    expect(res.status).toBe(200)
    const d = (await res.json()) as { owner: unknown; tools: { gh: boolean; ghAuth: boolean } }
    expect(d.owner).toBeNull()
    expect(d.tools.ghAuth).toBe(false)
  })
})

describe('GET /api/config?refresh=1', () => {
  it('contourne le cache des outils et re-détecte le compte', async () => {
    const { app, deps } = makeApp({ ghDown: true })
    let ghOk = false
    let versionCalls = 0
    deps.run = async (cmd, args) => {
      if (args[0] === '--version') versionCalls++
      if (cmd === 'gh' && !ghOk) return { ...ok, code: 1 }
      if (cmd === 'gh' && args[0] === 'api') return { ...ok, stdout: 'octocat\n' }
      return ok
    }
    const first = (await (await app.request('/api/config', { headers: HEADERS })).json()) as { owner: unknown; tools: { gh: boolean } }
    expect(first.owner).toBeNull()
    expect(first.tools.gh).toBe(false)
    ghOk = true
    const cached = (await (await app.request('/api/config', { headers: HEADERS })).json()) as { tools: { gh: boolean } }
    expect(cached.tools.gh).toBe(false) // cache de 30 s
    const calls = versionCalls
    const fresh = (await (await app.request('/api/config?refresh=1', { headers: HEADERS })).json()) as { owner: unknown; tools: { gh: boolean; ghAuth: boolean } }
    expect(versionCalls).toBeGreaterThan(calls)
    expect(fresh.tools).toMatchObject({ gh: true, ghAuth: true })
    expect(fresh.owner).toBe('octocat')
    expect(deps.config.owner).toBe('octocat')
  })
})

describe('POST /api/config', () => {
  const body = { projectsRoot: '/home/ada/code', roots: ['/home/ada/code'], language: 'en' }
  const post = (app: ReturnType<typeof makeApp>['app'], b: unknown, headers: Record<string, string> = POST_HEADERS) => app.request('/api/config', { method: 'POST', headers, body: JSON.stringify(b) })

  it('écrit la config, met à jour deps.config, firstRun passe à faux', async () => {
    const { app, deps, file } = makeApp()
    const res = await post(app, body)
    expect(res.status).toBe(200)
    expect(existsSync(file)).toBe(true)
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { owner: string; allowedOrigins?: unknown; port: number }
    expect(saved.owner).toBe('octocat')
    expect(saved.allowedOrigins).toBeUndefined()
    expect(saved.port).toBe(4242)
    expect(deps.config.roots).toEqual(['/home/ada/code'])
    expect(deps.config.owner).toBe('octocat')
    expect(deps.config.port).toBe(4242)
    const d = (await (await app.request('/api/config', { headers: HEADERS })).json()) as { firstRun: boolean; roots: string[] }
    expect(d.firstRun).toBe(false)
    expect(d.roots).toEqual(['/home/ada/code'])
  })
  it("n'enregistre jamais le port forcé par HOLOHQ_PORT", async () => {
    const { app, deps, file } = makeApp()
    deps.config.port = 4250 // override d'environnement, absent du fichier
    expect((await post(app, body)).status).toBe(200)
    expect(JSON.parse(readFileSync(file, 'utf8')).port).toBe(4242)
    expect(deps.config.port).toBe(4250) // le port en mémoire reste celui forcé
    writeFileSync(file, JSON.stringify({ port: 4300 }))
    expect((await post(app, body)).status).toBe(200)
    expect(JSON.parse(readFileSync(file, 'utf8')).port).toBe(4300)
  })
  it('projectsRoot hors des dossiers scannés : 400 explicite, rien écrit', async () => {
    const { app, file } = makeApp()
    const res = await post(app, { ...body, roots: ['/home/ada/other'] })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'configInvalid', vars: { field: 'projectsRoot', reason: 'projectsRootNotInRoots' } })
    expect(existsSync(file)).toBe(false)
  })
  it('langue invalide : 400, rien écrit', async () => {
    const { app, file } = makeApp()
    expect((await post(app, { ...body, language: 'de' })).status).toBe(400)
    expect(existsSync(file)).toBe(false)
  })
  it('refusé par la garde sans X-HoloHQ', async () => {
    const { app } = makeApp()
    expect((await post(app, body, { ...HEADERS, 'Content-Type': 'application/json' })).status).toBe(403)
  })
})

describe('owner null', () => {
  it('/api/remotes renvoie [] en 200', async () => {
    const { app, deps } = makeApp()
    deps.config.owner = null
    const res = await app.request('/api/remotes', { headers: HEADERS })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual([])
  })
  it("/api/home n'appelle pas la liste des dépôts et reste en ok", async () => {
    const { app, deps } = makeApp()
    deps.config.owner = null
    deps.config.roots = []
    const calls: string[] = []
    deps.run = async (cmd, args) => {
      calls.push(`${cmd} ${args.join(' ')}`)
      return { ...ok, code: 1 }
    }
    const res = await app.request('/api/home', { headers: HEADERS })
    expect(res.status).toBe(200)
    expect(((await res.json()) as { github: string }).github).toBe('ok')
    expect(calls.some((c) => c.includes('repositoryOwner'))).toBe(false)
  })
})

describe('detectTools sous Windows', () => {
  it('claude (claude.cmd) est cherché avec where, pas execFile claude', async () => {
    const calls: string[] = []
    const run: Run = async (cmd, args) => {
      calls.push(`${cmd} ${args.join(' ')}`)
      if (cmd === 'claude') throw new Error('ENOENT')
      return ok
    }
    expect((await detectTools(run, 'win32')).claude).toBe(true)
    expect(calls).toContain('where claude')
    expect(calls).not.toContain('claude --version')
    expect((await detectTools(async (cmd) => (cmd === 'where' ? { ...ok, code: 1 } : ok), 'win32')).claude).toBe(false)
    expect((await detectTools(run, 'linux')).claude).toBe(false)
  })
})

describe('GET /api/config hors premier lancement', () => {
  it('répond sans attendre la détection des outils, puis la sert depuis le cache', async () => {
    const { app, deps } = makeApp({ firstRun: false })
    let detections = 0
    deps.run = async (cmd, args) => {
      if (cmd === 'git' && args[0] === '--version') detections++
      if (cmd === 'gh' && args[0] === 'api') return { ...ok, stdout: 'octocat\n' }
      return ok
    }
    const first = (await (await app.request('/api/config', { headers: HEADERS })).json()) as { tools: unknown }
    expect(first.tools).toBeNull() // jamais calculé : inconnu, l'interface ne désactive rien
    await new Promise((r) => setTimeout(r, 0)) // détection lancée en arrière-plan
    expect(detections).toBe(1)
    const second = (await (await app.request('/api/config', { headers: HEADERS })).json()) as { tools: unknown }
    expect(second.tools).toEqual({ git: true, gh: true, ghAuth: true, claude: true })
    await new Promise((r) => setTimeout(r, 0))
    expect(detections).toBe(1) // moins de 30 s : pas de nouvelle détection
    const fresh = (await (await app.request('/api/config?refresh=1', { headers: HEADERS })).json()) as { tools: unknown }
    expect(fresh.tools).toEqual({ git: true, gh: true, ghAuth: true, claude: true })
    expect(detections).toBe(2)
  })
})

describe('owner gardé en mémoire dès un GET', () => {
  it('un compte détecté sert aux routes suivantes sans nouvel appel à gh', async () => {
    const { app, deps } = makeApp()
    let apiUser = 0
    deps.run = async (cmd, args) => {
      if (cmd === 'gh' && args[0] === 'api') {
        apiUser++
        return { ...ok, stdout: 'octocat\n' }
      }
      return ok
    }
    expect(deps.config.owner).toBeNull()
    await app.request('/api/config', { headers: HEADERS })
    expect(deps.config.owner).toBe('octocat')
    await app.request('/api/config', { headers: HEADERS })
    expect(apiUser).toBe(1)
  })
})

describe('labelSet suit la langue au premier lancement', () => {
  it('POST language en sans labelSet : labelSet en', async () => {
    const { app, deps, file } = makeApp()
    deps.config.labelSet = 'fr'
    const res = await app.request('/api/config', { method: 'POST', headers: POST_HEADERS, body: JSON.stringify({ projectsRoot: '/home/ada/code', roots: ['/home/ada/code'], language: 'en' }) })
    expect(res.status).toBe(200)
    expect(JSON.parse(readFileSync(file, 'utf8')).labelSet).toBe('en')
  })
  it("hors premier lancement, le labelSet existant est conservé", async () => {
    const { app, deps, file } = makeApp({ firstRun: false })
    deps.config.labelSet = 'fr'
    await app.request('/api/config', { method: 'POST', headers: POST_HEADERS, body: JSON.stringify({ projectsRoot: '/home/ada/code', roots: ['/home/ada/code'], language: 'en' }) })
    expect(JSON.parse(readFileSync(file, 'utf8')).labelSet).toBe('fr')
  })
})

describe('POST /api/config : dossiers exclus et jeu de labels', () => {
  it('exclude (nom et chemin absolu) et labelSet sont enregistrés', async () => {
    const { app, deps, file } = makeApp({ firstRun: false })
    const res = await app.request('/api/config', {
      method: 'POST',
      headers: POST_HEADERS,
      body: JSON.stringify({ projectsRoot: '/home/ada/code', roots: ['/home/ada/code'], language: 'en', exclude: ['node_modules', '/home/ada/old'], labelSet: 'en' }),
    })
    expect(res.status).toBe(200)
    expect(deps.config.exclude).toEqual(['node_modules', '/home/ada/old'])
    expect(deps.config.labelSet).toBe('en')
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    expect(saved.exclude).toEqual(['node_modules', '/home/ada/old'])
    expect(saved.labelSet).toBe('en')
  })
})

describe('POST /api/config : apparence', () => {
  it('thème et effets enregistrés, renvoyés par le GET suivant', async () => {
    const { app, deps, file } = makeApp({ firstRun: false })
    const appearance = { theme: 'mars', effects: 'subtle' }
    const res = await app.request('/api/config', {
      method: 'POST',
      headers: POST_HEADERS,
      body: JSON.stringify({ projectsRoot: '/home/ada/code', roots: ['/home/ada/code'], language: 'en', appearance }),
    })
    expect(res.status).toBe(200)
    expect(deps.config.appearance).toEqual(appearance)
    expect(JSON.parse(readFileSync(file, 'utf8')).appearance).toEqual(appearance)
    const d = (await (await app.request('/api/config', { headers: HEADERS })).json()) as { appearance: unknown }
    expect(d.appearance).toEqual(appearance)
  })
})

describe('détection des outils : démarrage et concurrence', () => {
  it('après startToolsDetection, GET /api/config (hors premier lancement) renvoie tools', async () => {
    const { app, deps } = makeApp({ firstRun: false })
    await startToolsDetection(deps)
    const d = (await (await app.request('/api/config', { headers: HEADERS })).json()) as { tools: unknown }
    expect(d.tools).toEqual({ git: true, gh: true, ghAuth: true, claude: true })
  })
  it("une détection lente et plus ancienne n'écrase pas un Revérifier plus récent", async () => {
    const { app, deps } = makeApp({ firstRun: false })
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    let gitCalls = 0
    deps.run = async (cmd, args) => {
      if (cmd === 'git' && args[0] === '--version' && gitCalls++ === 0) {
        await gate // la première détection (arrière-plan) est lente
        return { ...ok, code: 1 } // et son résultat est périmé (git KO)
      }
      return ok
    }
    await app.request('/api/config', { headers: HEADERS }) // lance la détection lente en arrière-plan
    const fresh = (await (await app.request('/api/config?refresh=1', { headers: HEADERS })).json()) as { tools: { git: boolean } }
    expect(fresh.tools.git).toBe(true)
    release()
    await new Promise((r) => setTimeout(r, 20))
    const after = (await (await app.request('/api/config', { headers: HEADERS })).json()) as { tools: { git: boolean } }
    expect(after.tools.git).toBe(true)
  })
})

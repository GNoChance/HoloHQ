import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../server/app.js'
import { CONFIG_REASONS, ERROR_CODES, ERROR_EN, errorBody } from '../shared/errors.js'
import { validateConfigInput } from '../server/config.js'
import { ApiError, api } from '../web/src/api'
import { en } from '../web/src/i18n/en'
import { errorText } from '../web/src/i18n/errorText'
import { fr } from '../web/src/i18n/fr'
import { translate, type Dict } from '../web/src/i18n/translate'
import { TEST_CONFIG, TEST_SETUP } from './helpers/config.js'

const dicts = { en, fr } as Record<'en' | 'fr', Dict>
const makeT = (lang: 'en' | 'fr') => ((key: string, vars?: Record<string, string | number>) => translate(lang, dicts, key, vars)) as Parameters<typeof errorText>[1]

describe('errorBody', () => {
  it('texte anglais sans variables', () => {
    expect(errorBody('unknownProject')).toEqual({ error: 'Unknown project', code: 'unknownProject' })
  })
  it('variables interpolées, detail entre parenthèses', () => {
    expect(errorBody('editorNotFound', { editor: 'code' })).toEqual({
      error: 'Editor not found (code): set it in Settings',
      code: 'editorNotFound',
      vars: { editor: 'code' },
    })
    expect(errorBody('conflict', undefined, 'boom').error).toBe('Conflict (boom)')
  })
  it('la raison d’un réglage refusé est écrite en anglais dans error', () => {
    expect(errorBody('configInvalid', { field: 'projectsRoot', reason: 'absolutePath' }).error).toBe('projectsRoot: absolute path expected')
  })
})

describe('dictionnaires d’erreurs', () => {
  it('chaque ErrorCode a errors.<code> dans en et dans fr', () => {
    for (const code of ERROR_CODES) {
      expect(en, code).toHaveProperty([`errors.${code}`])
      expect(fr, code).toHaveProperty([`errors.${code}`])
    }
  })
  it('chaque raison de réglage a errors.reason.<raison> dans en et dans fr', () => {
    for (const r of CONFIG_REASONS) {
      expect(en, r).toHaveProperty([`errors.reason.${r}`])
      expect(fr, r).toHaveProperty([`errors.reason.${r}`])
    }
  })
  it('le texte anglais du serveur et celui du dictionnaire coïncident', () => {
    for (const code of ERROR_CODES) expect((en as Dict)[`errors.${code}`], code).toBe(ERROR_EN[code])
  })
})

describe('routes : codes d’erreur', () => {
  const app = createApp({ setup: TEST_SETUP, config: { ...TEST_CONFIG, allowedOrigins: ['http://localhost:4242'], roots: [], exclude: [] }, run: async () => ({ stdout: '', stderr: '', code: 1 }), now: () => new Date(), spawnDetached: () => {} })
  it('projet inconnu : 404 unknownProject', async () => {
    const res = await app.request('/api/projects/zzz/detail', { headers: { Host: 'localhost:4242' } })
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ code: 'unknownProject' })
  })
  it('hôte refusé : 403 hostRefused', async () => {
    const res = await app.request('/api/projects', { headers: { Host: 'evil.test' } })
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'hostRefused' })
  })
  it('POST /api/config avec un chemin relatif : 400 configInvalid', async () => {
    const res = await app.request('/api/config', {
      method: 'POST',
      headers: { Host: 'localhost:4242', 'X-HoloHQ': '1', Origin: 'http://localhost:4242', 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectsRoot: 'relative/dir', roots: ['relative/dir'], language: 'en' }),
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'configInvalid', vars: { field: 'projectsRoot', reason: 'absolutePath' } })
  })
})

describe('errorText', () => {
  it('ApiError sans code : son message', () => {
    expect(errorText(new ApiError('Something broke', 500), makeT('fr'))).toBe('Something broke')
  })
  it('ApiError avec un code inconnu : son message, jamais la clé', () => {
    expect(errorText(new ApiError('From a newer server', 400, 'brandNewCode'), makeT('fr'))).toBe('From a newer server')
  })
  it('code connu : traduit avec ses variables, selon la langue', () => {
    const e = new ApiError('Editor not found (code): set it in Settings', 400, 'editorNotFound', { editor: 'code' })
    expect(errorText(e, makeT('en'))).toBe('Editor not found (code): set it in Settings')
    expect(errorText(e, makeT('fr'))).toBe('Éditeur introuvable (code) : règle-le dans Réglages')
  })
  it('la raison d’un réglage est traduite à son tour', () => {
    const e = new ApiError('x', 400, 'configInvalid', { field: 'projectsRoot', reason: 'absolutePath' })
    expect(errorText(e, makeT('fr'))).toBe('Dossier des nouveaux projets : chemin absolu attendu')
    expect(errorText(e, makeT('en'))).toBe('Folder for new projects: absolute path expected')
  })
  it('erreur sans message ni code : jamais vide', () => {
    expect(errorText(new Error(''), makeT('en'))).toBe('Unknown error')
    expect(errorText(new Error(''), makeT('fr'))).toBe('Erreur inconnue')
    expect(errorText(undefined, makeT('fr'))).toBe('Erreur inconnue')
    expect(errorText(undefined, makeT('en'))).not.toBe('')
  })
  it('Error ordinaire : son message', () => {
    expect(errorText(new Error('boom'), makeT('fr'))).toBe('boom')
  })
})

describe('correctifs de revue', () => {
  it('githubUnreachable : traduit en français, sans mélange de langues', () => {
    const e = new ApiError('GitHub unreachable', 502, 'githubUnreachable')
    expect(errorText(e, makeT('fr'))).toBe('GitHub injoignable')
    expect(errorText(e, makeT('en'))).toBe('GitHub unreachable')
  })
  it('GET /detail avec gh en échec : 502 githubUnreachable', async () => {
    const { mkdtemp, mkdir } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const root = await mkdtemp(join(tmpdir(), 'holohq-err-'))
    await mkdir(join(root, 'p', '.git'), { recursive: true })
    const run = async (cmd: string, args: string[]) =>
      cmd === 'git' && args.includes('remote') ? { stdout: 'https://github.com/octocat/p.git\n', stderr: '', code: 0 } : cmd === 'git' ? { stdout: '## main\n', stderr: '', code: 0 } : { stdout: '', stderr: 'offline', code: 1 }
    const app = createApp({ setup: TEST_SETUP, config: { ...TEST_CONFIG, allowedOrigins: ['http://localhost:4242'], roots: [root], exclude: [] }, run, now: () => new Date(), spawnDetached: () => {} })
    const h = { Host: 'localhost:4242' }
    const list = (await (await app.request('/api/projects', { headers: h })).json()) as Array<{ id: string }>
    const res = await app.request(`/api/projects/${list[0].id}/detail`, { headers: h })
    expect(res.status).toBe(502)
    expect(await res.json()).toMatchObject({ code: 'githubUnreachable' })
  })
  it('code connu sans les variables de son texte : on garde le message reçu', () => {
    const e = new ApiError('gh said no', 502, 'github')
    expect(errorText(e, makeT('fr'))).toBe('gh said no')
    expect(errorText(new ApiError('gh said no', 502, 'github', { detail: 'offline' }), makeT('fr'))).toBe('Erreur GitHub : offline')
  })
})

describe('champs nommés dans les messages', () => {
  // Tous les identifiants de champ que le serveur peut placer dans vars.field.
  const FIELDS = ['projectsRoot', 'roots', 'language', 'exclude', 'labelSet', 'editorCommand', 'terminal', 'owner', 'skills', 'skills.resume', 'skills.wrapUp', 'skills.kickoff', 'appearance', 'enabled', 'title', 'theme', 'effort', 'impact', 'dueOn']
  it('chaque champ a un libellé traduit, jamais son identifiant brut', () => {
    for (const lang of ['en', 'fr'] as const)
      for (const field of FIELDS) {
        const text = errorText(new ApiError('x', 400, 'fieldInvalid', { field }), makeT(lang))
        expect(text, `${lang} ${field}`).not.toContain(field)
      }
  })
  it('fieldRequired / fieldInvalid : libellé du champ, en et fr', () => {
    expect(errorText(new ApiError('x', 400, 'fieldRequired', { field: 'title' }), makeT('en'))).toBe('Title is required')
    expect(errorText(new ApiError('x', 400, 'fieldRequired', { field: 'title' }), makeT('fr'))).toBe('Titre : champ requis')
    expect(errorText(new ApiError('x', 400, 'fieldInvalid', { field: 'dueOn' }), makeT('fr'))).toBe('Échéance : valeur invalide')
    expect(errorText(new ApiError('x', 400, 'configInvalid', { field: 'skills.resume', reason: 'skill' }), makeT('fr'))).toBe('Skill de reprise : nom de skill invalide ou clé inconnue')
  })
  it('champ inconnu de l’interface : identifiant affiché tel quel', () => {
    expect(errorText(new ApiError('x', 400, 'configInvalid', { field: 'skills.zzz', reason: 'skill' }), makeT('en'))).toBe('skills.zzz: invalid skill name or unknown key')
  })
  it('exclude refusé : raison excludeEntry (chemin absolu ou nom de dossier)', () => {
    const base = { projectsRoot: '/home/ada/code', roots: ['/home/ada/code'], language: 'en' }
    expect(validateConfigInput({ ...base, exclude: ['rel/ative'] }, 'linux')).toMatchObject({ ok: false, code: 'configInvalid', vars: { field: 'exclude', reason: 'excludeEntry' } })
    expect(validateConfigInput({ ...base, exclude: 'node_modules' }, 'linux')).toMatchObject({ ok: false, vars: { field: 'exclude', reason: 'excludeEntry' } })
    expect(validateConfigInput({ ...base, exclude: ['--help'] }, 'linux')).toMatchObject({ ok: false, vars: { field: 'exclude', reason: 'leadingDash' } })
    const e = new ApiError('x', 400, 'configInvalid', { field: 'exclude', reason: 'excludeEntry' })
    expect(errorText(e, makeT('en'))).toBe('Excluded folders: absolute path or folder name expected')
    expect(errorText(e, makeT('fr'))).toBe('Dossiers exclus : chemin absolu ou nom de dossier attendu')
  })
})

describe('api : corps d’erreur', () => {
  afterEach(() => vi.unstubAllGlobals())
  const caught = async (): Promise<unknown> => api.get('/api/x').then(() => null, (e: unknown) => e)
  it('corps non JSON : erreur interne traduite avec le statut', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>Bad gateway</html>', { status: 502 }))
    const e = await caught()
    expect(e).toBeInstanceOf(ApiError)
    expect(e).toMatchObject({ status: 502, code: 'internal', vars: { detail: '502' } })
    expect(errorText(e, makeT('fr'))).toBe('Erreur interne : 502')
    expect(errorText(e, makeT('en'))).toBe('Internal error: 502')
  })
  it('ancien format sans code : le texte reçu', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'Old server says no' }), { status: 400 }))
    const e = await caught()
    expect(e).toMatchObject({ code: undefined })
    expect(errorText(e, makeT('fr'))).toBe('Old server says no')
  })
})

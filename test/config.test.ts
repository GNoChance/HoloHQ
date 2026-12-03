import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configPath, defaultConfig, loadConfig, saveConfig } from '../server/config'

const tmp = (): string => mkdtempSync(join(tmpdir(), 'holohq-'))
const ctx = { home: '/home/ada', exists: () => false, locale: 'en-US' }

describe('configPath', () => {
  it('HOLOHQ_CONFIG prime', () => {
    expect(configPath({ HOLOHQ_CONFIG: '/x/c.json' }, 'linux', '/home/ada')).toBe('/x/c.json')
  })
  it('Windows : dossier APPDATA', () => {
    const p = configPath({ APPDATA: 'C:\\U\\AppData\\Roaming' }, 'win32', 'C:\\U')
    expect(p.endsWith('holohq\\config.json')).toBe(true)
  })
  it('macOS : Library/Application Support', () => {
    expect(configPath({}, 'darwin', '/Users/ada')).toBe('/Users/ada/Library/Application Support/holohq/config.json')
  })
  it('Linux : ~/.config par défaut', () => {
    expect(configPath({}, 'linux', '/home/ada')).toBe('/home/ada/.config/holohq/config.json')
  })
  it('Linux : XDG_CONFIG_HOME', () => {
    expect(configPath({ XDG_CONFIG_HOME: '/xdg' }, 'linux', '/home/ada')).toBe('/xdg/holohq/config.json')
  })
})

describe('defaultConfig', () => {
  it('prend le premier dossier de projets existant, langue fr', () => {
    const c = defaultConfig('/home/ada', (p) => p === '/home/ada/code', 'fr-FR')
    expect(c.projectsRoot).toBe('/home/ada/code')
    expect(c.roots).toEqual(['/home/ada/code'])
    expect(c.language).toBe('fr')
    expect(c.labelSet).toBe('fr')
    expect(c.owner).toBeNull()
    expect(c.port).toBe(4242)
    expect(c.editorCommand).toBe('code')
    expect(c.terminal).toBeNull()
    expect(c.skills).toEqual({ resume: 'holohq:catch-up', wrapUp: 'holohq:wrap-up', kickoff: 'holohq:kickoff' })
  })
  it('retombe sur ~/Projects, langue en', () => {
    const c = defaultConfig('/home/ada', () => false, 'en-US')
    expect(c.projectsRoot).toBe('/home/ada/Projects')
    expect(c.language).toBe('en')
    expect(c.labelSet).toBe('en')
  })
})

describe('loadConfig', () => {
  it('fichier absent : premier lancement, pas d’erreur', () => {
    const r = loadConfig(join(tmp(), 'nope.json'), ctx)
    expect(r.firstRun).toBe(true)
    expect(r.configError).toBeNull()
    expect(r.config.allowedOrigins).toEqual(['http://localhost:4242', 'http://127.0.0.1:4242'])
  })
  it('JSON cassé : premier lancement + configError, valeurs par défaut', () => {
    const f = join(tmp(), 'bad.json')
    writeFileSync(f, '{ pas du json')
    const r = loadConfig(f, ctx)
    expect(r.firstRun).toBe(true)
    expect(r.configError).not.toBeNull()
    expect(r.config.port).toBe(4242)
  })
  it('fusionne le fichier sur les défauts, skills champ par champ', () => {
    const f = join(tmp(), 'c.json')
    writeFileSync(f, '{"owner":"octocat","skills":{"resume":"reprise"}}')
    const r = loadConfig(f, ctx)
    expect(r.firstRun).toBe(false)
    expect(r.configError).toBeNull()
    expect(r.config.owner).toBe('octocat')
    expect(r.config.skills.resume).toBe('reprise')
    expect(r.config.skills.wrapUp).toBe('holohq:wrap-up')
  })
  it('allowedOrigins suit le port ; dev ajoute 5173', () => {
    const f = join(tmp(), 'c.json')
    writeFileSync(f, '{ "port": 5000 }')
    expect(loadConfig(f, { ...ctx, dev: true }).config.allowedOrigins).toEqual(['http://localhost:5000', 'http://127.0.0.1:5000', 'http://localhost:5173'])
  })
})

describe('saveConfig', () => {
  it('crée le dossier', async () => {
    const f = join(tmp(), 'sub', 'dir', 'config.json')
    const { allowedOrigins: _a, ...cfg } = loadConfig(f, ctx).config
    await saveConfig(f, cfg, false)
    expect(JSON.parse(readFileSync(f, 'utf8')).port).toBe(4242)
  })
  it('hadError : copie l’ancien fichier en .bak', async () => {
    const d = tmp()
    mkdirSync(d, { recursive: true })
    const f = join(d, 'config.json')
    writeFileSync(f, '{ cassé')
    const { allowedOrigins: _a, ...cfg } = loadConfig(f, ctx).config
    await saveConfig(f, cfg, true)
    expect(readFileSync(f + '.bak', 'utf8')).toBe('{ cassé')
    expect(JSON.parse(readFileSync(f, 'utf8')).port).toBe(4242)
  })
})

import { validateConfigInput } from '../server/config'

describe('validateConfigInput : durcissement (valeurs destinées à execFile)', () => {
  const base = { projectsRoot: '/home/ada/code', roots: ['/home/ada/code'], language: 'en' }
  const bad = (patch: Record<string, unknown>, platform: NodeJS.Platform = 'linux') => validateConfigInput({ ...base, ...patch }, platform).ok
  it('exige des chemins absolus selon la plateforme', () => {
    expect(bad({ projectsRoot: 'code' })).toBe(false)
    expect(bad({ roots: ['relatif/dir'] })).toBe(false)
    expect(bad({ exclude: ['rel/ative'] })).toBe(false)
    const winDir = ['C:', 'code'].join(String.fromCharCode(92))
    expect(validateConfigInput({ projectsRoot: winDir, roots: [winDir], language: 'en' }, 'win32').ok).toBe(true)
    expect(validateConfigInput({ projectsRoot: winDir, roots: [winDir], language: 'en' }, 'linux').ok).toBe(false)
    expect(bad({ roots: ['relatif'] }, 'win32')).toBe(false)
  })
  it('exclude accepte un chemin absolu ou un simple nom', () => {
    expect(bad({ exclude: ['node_modules', '/home/ada/code/old'] })).toBe(true)
  })
  it('refuse un « - » initial et NUL / retours à la ligne', () => {
    expect(bad({ projectsRoot: '-rf' })).toBe(false)
    expect(bad({ roots: ['/ok', '/a\nb'] })).toBe(false)
    expect(bad({ roots: ['/a\0b'] })).toBe(false)
    expect(bad({ exclude: ['x' + String.fromCharCode(13) + 'y'] })).toBe(false)
    expect(bad({ exclude: ['--help'] })).toBe(false)
    expect(bad({ editorCommand: '-e' })).toBe(false)
  })
  it('editorCommand et terminal : exécutable sans espace ni métacaractère', () => {
    for (const k of ['editorCommand', 'terminal']) {
      expect(bad({ [k]: 'code' })).toBe(true)
      expect(bad({ [k]: '/usr/bin/gnome-terminal' })).toBe(true)
      expect(bad({ [k]: ['C:', 'Tools', 'wt.exe'].join(String.fromCharCode(92)) })).toBe(true)
      for (const evil of ['code --wait', 'code;rm', 'a$(b)', 'a`b`', 'a|b', 'a&b', 'a"b', "a'b", 'a>b']) expect(bad({ [k]: evil })).toBe(false)
    }
    expect(bad({ terminal: null })).toBe(true)
  })
  it('trim et dédoublonne', () => {
    const r = validateConfigInput({ ...base, projectsRoot: '  /home/ada/code ', roots: ['/home/ada/code', '/a', ' /a', '/b '], editorCommand: ' vim ' }, 'linux')
    expect(r.ok && r.value).toMatchObject({ projectsRoot: '/home/ada/code', roots: ['/home/ada/code', '/a', '/b'], editorCommand: 'vim' })
  })
  it('projectsRoot doit faire partie des dossiers scannés', () => {
    expect(validateConfigInput({ ...base, roots: ['/home/ada/other'] }, 'linux')).toMatchObject({ ok: false, code: 'configInvalid', vars: { field: 'projectsRoot', reason: 'projectsRootNotInRoots' } })
    expect(validateConfigInput({ ...base, roots: [] }, 'linux')).toMatchObject({ ok: false, code: 'configInvalid', vars: { field: 'projectsRoot', reason: 'projectsRootNotInRoots' } })
    expect(bad({ roots: ['/home/ada/other', ' /home/ada/code '] })).toBe(true)
  })
})

describe('loadConfig : projectsRoot et roots lus champ par champ', () => {
  it('un fichier valide avec projectsRoot hors des dossiers par défaut est chargé tel quel', () => {
    const file = join(tmp(), 'config.json')
    writeFileSync(file, JSON.stringify({ projectsRoot: '/srv/p', roots: ['/srv/q', '/srv/p'] }))
    const { config } = loadConfig(file, ctx)
    expect(config.projectsRoot).toBe('/srv/p')
    expect(config.roots).toEqual(['/srv/q', '/srv/p'])
  })
})

describe('loadConfig : valeurs dangereuses du fichier ignorées', () => {
  it('retombe sur le défaut', () => {
    const file = join(tmp(), 'config.json')
    writeFileSync(file, JSON.stringify({ editorCommand: 'code --evil', roots: ['relatif'], exclude: ['-x'] }))
    const { config } = loadConfig(file, ctx)
    expect(config.editorCommand).toBe('code')
    expect(config.roots).toEqual(['/home/ada/projects'.replace('projects', 'Projects')])
    expect(config.exclude).toEqual([])
  })
})

import { DEFAULT_APPEARANCE } from '../shared/themes'

describe('apparence (thème et effets)', () => {
  const base = { projectsRoot: '/home/ada/code', roots: ['/home/ada/code'], language: 'en' }
  it('par défaut : Holo, effets complets', () => {
    expect(defaultConfig('/home/ada', () => false, 'en-US').appearance).toEqual(DEFAULT_APPEARANCE)
  })
  it('thème inconnu et effets invalides dans le fichier → Holo, effets complets', () => {
    const f = join(tmp(), 'c.json')
    writeFileSync(f, '{"appearance":{"theme":"zzz","effects":"loud"}}')
    expect(loadConfig(f, ctx).config.appearance).toEqual(DEFAULT_APPEARANCE)
  })
  it('champ par champ : un thème valide est gardé, une couleur Perso invalide est écartée', () => {
    const f = join(tmp(), 'c.json')
    writeFileSync(f, JSON.stringify({ appearance: { theme: 'nebula', effects: 'loud', custom: { accent: 'blue', accent2: '#ffb547', mode: 'dark' } } }))
    expect(loadConfig(f, ctx).config.appearance).toEqual({ theme: 'nebula', effects: 'full' })
    writeFileSync(f, JSON.stringify({ appearance: 'mars' }))
    expect(loadConfig(f, ctx).config.appearance).toEqual(DEFAULT_APPEARANCE)
  })
  it('fichier avec Perso sans couleurs valides → Holo', () => {
    const f = join(tmp(), 'c.json')
    writeFileSync(f, JSON.stringify({ appearance: { theme: 'custom', effects: 'subtle' } }))
    expect(loadConfig(f, ctx).config.appearance).toEqual({ theme: 'holo', effects: 'subtle' })
    writeFileSync(f, JSON.stringify({ appearance: { theme: 'custom', effects: 'full', custom: { accent: '#fff', accent2: '#ffb547', mode: 'dark' } } }))
    expect(loadConfig(f, ctx).config.appearance).toEqual(DEFAULT_APPEARANCE)
  })
  it('validateConfigInput : couleur Perso invalide → reason appearance', () => {
    const r = validateConfigInput({ ...base, appearance: { theme: 'custom', effects: 'full', custom: { accent: 'blue', accent2: '#ffb547', mode: 'dark' } } }, 'linux')
    expect(r).toMatchObject({ ok: false, code: 'configInvalid', vars: { field: 'appearance', reason: 'appearance' } })
    expect(validateConfigInput({ ...base, appearance: { theme: 'zzz', effects: 'full' } }, 'linux')).toMatchObject({ ok: false, vars: { reason: 'appearance' } })
    expect(validateConfigInput({ ...base, appearance: { theme: 'mars', effects: 'loud' } }, 'linux')).toMatchObject({ ok: false, vars: { reason: 'appearance' } })
    // Perso sans ses couleurs : refusé (l'interface afficherait Holo en croyant Perso choisi).
    expect(validateConfigInput({ ...base, appearance: { theme: 'custom', effects: 'full' } }, 'linux')).toMatchObject({ ok: false, code: 'configInvalid', vars: { field: 'appearance', reason: 'appearance' } })
    const good = { theme: 'custom', effects: 'subtle', custom: { accent: '#123456', accent2: '#ABCDEF', mode: 'light' } }
    expect(validateConfigInput({ ...base, appearance: good }, 'linux')).toEqual({ ok: true, value: expect.objectContaining({ appearance: { ...good, custom: { ...good.custom, accent2: '#abcdef' } } }) })
  })
})

describe('validateConfigInput : projectsRoot dans roots selon la plateforme', () => {
  it('win32 : casse et séparateur final ignorés', () => {
    const input = { projectsRoot: 'C:\\Users\\ada\\Code\\', roots: ['c:\\users\\ada\\code'], language: 'en' }
    expect(validateConfigInput(input, 'win32').ok).toBe(true)
  })
  it('posix : comparaison exacte', () => {
    expect(validateConfigInput({ projectsRoot: '/home/ada/Code', roots: ['/home/ada/code'], language: 'en' }, 'linux').ok).toBe(false)
  })
})

describe('floor view setting', () => {
  const base = { projectsRoot: '/home/ada/code', roots: ['/home/ada/code'], language: 'en' }
  const fileWith = (appearance: unknown) => {
    const f = join(mkdtempSync(join(tmpdir(), 'holohq-floor-')), 'config.json')
    writeFileSync(f, JSON.stringify({ appearance }))
    return f
  }
  it('config accepts appearance.floor', () => {
    const r = validateConfigInput({ ...base, appearance: { theme: 'holo', effects: 'full', floor: 'tower' } }, 'linux')
    expect(r).toEqual({ ok: true, value: expect.objectContaining({ appearance: { theme: 'holo', effects: 'full', floor: 'tower' } }) })
    expect(loadConfig(fileWith({ theme: 'holo', effects: 'full', floor: 'tower' }), ctx).config.appearance).toEqual({ theme: 'holo', effects: 'full', floor: 'tower' })
  })
  it('config rejects an unknown floor', () => {
    expect(validateConfigInput({ ...base, appearance: { theme: 'holo', effects: 'full', floor: 'loft' } }, 'linux')).toMatchObject({ ok: false, vars: { field: 'appearance', reason: 'appearance' } })
  })
  it('file with unknown floor falls back', () => {
    expect(loadConfig(fileWith({ theme: 'holo', effects: 'full', floor: 'loft' }), ctx).config.appearance).toEqual({ theme: 'holo', effects: 'full' })
  })
})

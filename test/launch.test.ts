import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.js'
import { NEW_SKILL_PROMPT } from '../server/claude/prompt.js'
import { claudeLaunch, editorLaunch, pathLookup, type LaunchCtx } from '../server/launch.js'
import { TEST_CONFIG as DEFAULTS, TEST_SETUP } from './helpers/config.js'
import type { Run } from '../server/exec.js'
import { getProject } from '../server/routes/projects.js'

const root = await mkdtemp(join(tmpdir(), 'holohq-launch-'))
afterAll(() => rm(root, { recursive: true, force: true }))
const proj = join(root, 'Café x y')
const gdir = join(root, 'global')
await mkdir(join(proj, '.git'), { recursive: true })
await mkdir(join(proj, '.claude', 'skills', 'avant-push'), { recursive: true })
await writeFile(join(proj, '.claude', 'skills', 'avant-push', 'SKILL.md'), '---\nname: avant-push\ndescription: "Contrôle"\n---\n')
await mkdir(join(gdir, 'reprise'), { recursive: true })
await writeFile(join(gdir, 'reprise', 'SKILL.md'), '---\nname: reprise\ndescription: r\n---\n')

const run: Run = async (_c, args) => {
  if (args.includes('remote')) return { stdout: '', stderr: '', code: 2 }
  return { stdout: '', stderr: '', code: 0 }
}
const calls: Array<[string, string[], string | undefined]> = []
const config = { ...DEFAULTS, allowedOrigins: ['http://localhost:4242'], roots: [root], exclude: [], globalSkillsDir: gdir, skills: { resume: 'reprise', wrapUp: 'fin-session', kickoff: 'holohq:kickoff' }, editorCommand: 'code' }
// Hôte simulé : Windows avec wt.exe (déterministe quel que soit l'OS qui lance les tests).
const host = { platform: 'win32' as NodeJS.Platform, env: {}, has: (_e: string) => true }
const deps = { setup: TEST_SETUP, config, run, now: () => new Date(), spawnDetached: (c: string, a: string[], d?: string) => void calls.push([c, a, d]), launchHost: host }
const app = createApp(deps)
const post = (path: string, body?: unknown) =>
  app.request(path, {
    method: 'POST',
    headers: { Host: 'localhost:4242', Origin: 'http://localhost:4242', 'X-HoloHQ': '1', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const list = await app.request('/api/projects', { headers: { Host: 'localhost:4242' } })
const id = ((await list.json()) as Array<{ id: string; path: string }>)[0].id
const path = (await getProject(id, deps))!.path

describe('skills et lancement', () => {
  it('GET skills', async () => {
    const res = await app.request(`/api/projects/${id}/skills`, { headers: { Host: 'localhost:4242' } })
    expect(res.status).toBe(200)
    expect(((await res.json()) as Array<{ name: string }>).map((s) => s.name)).toEqual(['avant-push', 'reprise', 'holohq:kickoff'])
  })
  it('launch valide (chemin avec espace et accent)', async () => {
    calls.length = 0
    const res = await post(`/api/projects/${id}/launch`, { skill: 'avant-push' })
    expect(res.status).toBe(202)
    expect(calls).toEqual([['wt.exe', ['-d', path, 'cmd.exe', '/k', 'set', 'NoDefaultCurrentDirectoryInExePath=1&&', 'claude', '/avant-push'], undefined]])
    expect(path).toContain('Café x y')
  })
  it('launch accepte une skill de plugin configurée', async () => {
    calls.length = 0
    const res = await post(`/api/projects/${id}/launch`, { skill: 'holohq:kickoff' })
    expect(res.status).toBe(202)
    expect(calls[0][1].at(-1)).toBe('/holohq:kickoff')
  })
  it('launch refuse une injection, un skill inconnu, un corps invalide', async () => {
    calls.length = 0
    expect((await post(`/api/projects/${id}/launch`, { skill: 'avant-push && calc' })).status).toBe(400)
    expect((await post(`/api/projects/${id}/launch`, { skill: 'inconnue' })).status).toBe(400)
    expect((await post(`/api/projects/${id}/launch`, { skill: 42 })).status).toBe(400)
    expect((await post(`/api/projects/${id}/launch`)).status).toBe(400)
    expect(calls).toEqual([])
  })
  it('projet inconnu : 404', async () => {
    expect((await post('/api/projects/zzz/launch', { skill: 'reprise' })).status).toBe(404)
    expect((await post('/api/projects/zzz/open-vscode')).status).toBe(404)
  })
  it('open-vscode', async () => {
    calls.length = 0
    const res = await post(`/api/projects/${id}/open-vscode`)
    expect(res.status).toBe(202)
    expect(calls).toEqual([['cmd.exe', ['/c', 'code', path], undefined]])
  })
  it('open-vscode : éditeur introuvable → 400 explicite, rien de lancé', async () => {
    const saved = { ...host }
    host.has = (e: string) => e !== 'code'
    try {
      calls.length = 0
      const res = await post(`/api/projects/${id}/open-vscode`)
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ code: 'editorNotFound', vars: { editor: 'code' } })
      expect(calls).toEqual([])
    } finally {
      Object.assign(host, saved)
    }
  })
  it('launch sans X-HoloHQ : 403', async () => {
    const res = await app.request(`/api/projects/${id}/launch`, { method: 'POST', headers: { Host: 'localhost:4242', Origin: 'http://localhost:4242' }, body: '{}' })
    expect(res.status).toBe(403)
  })

  it('chemin de projet contenant ; : launch refusé (400)', async () => {
    const semi = join(root, 'a;b')
    await mkdir(join(semi, '.git'), { recursive: true })
    await mkdir(join(semi, '.claude', 'skills', 'sk'), { recursive: true })
    await writeFile(join(semi, '.claude', 'skills', 'sk', 'SKILL.md'), '---\nname: sk\ndescription: d\n---\n')
    const l = await app.request('/api/projects', { headers: { Host: 'localhost:4242' } })
    const sid = ((await l.json()) as Array<{ id: string; path: string }>).find((p) => p.path.includes('a;b'))!.id
    calls.length = 0
    const res = await post(`/api/projects/${sid}/launch`, { skill: 'sk' })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'pathSemicolon' })
    expect(calls).toEqual([])
  })

  it('claudeLaunch en erreur (Linux sans terminal) : 400 avec le message, rien de lancé', async () => {
    const saved = { ...host }
    host.platform = 'linux'
    host.has = () => false
    try {
      calls.length = 0
      const res = await post(`/api/projects/${id}/launch`, { skill: 'avant-push' })
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ code: 'noTerminal' })
      expect(calls).toEqual([])
    } finally {
      Object.assign(host, saved)
    }
  })
})

const ctx = (o: Partial<LaunchCtx>): LaunchCtx => ({ platform: 'linux', terminal: null, env: {}, has: () => false, ...o })
const ok = (r: ReturnType<typeof claudeLaunch>) => {
  if ('error' in r) throw new Error(r.error)
  return r
}
/** Décode le littéral AppleScript qui suit `marker` (seuls \\ et \" y sont échappés) : ce que reçoit le shell. */
function appleLiteral(script: string, marker: string): string {
  const start = script.indexOf(marker + '"')
  if (start < 0) throw new Error(`${marker} absent`)
  let out = ''
  for (let i = start + marker.length + 1; i < script.length; i++) {
    const ch = script[i]
    if (ch === '\\') {
      out += script[++i]
      continue
    }
    if (ch === '"') return out
    out += ch
  }
  throw new Error('littéral non terminé')
}

describe('claudeLaunch : win32', () => {
  const p = 'C:\\Projets\\Café x y'
  // cmd.exe cherche d'abord dans le dossier courant (= le projet) : sans NoDefaultCurrentDirectoryInExePath,
  // un claude.cmd posé à la racine du dépôt passerait avant le vrai claude.
  it('avec wt.exe : arguments exacts, recherche dans le dossier courant coupée', () => {
    expect(claudeLaunch(p, { skill: 'reprise' }, ctx({ platform: 'win32', has: (e) => e === 'wt.exe' }))).toEqual({
      cmd: 'wt.exe', args: ['-d', p, 'cmd.exe', '/k', 'set', 'NoDefaultCurrentDirectoryInExePath=1&&', 'claude', '/reprise'],
    })
  })
  it('terminal: wt force wt.exe', () => {
    expect(ok(claudeLaunch(p, { skill: 'reprise' }, ctx({ platform: 'win32', terminal: 'wt' }))).cmd).toBe('wt.exe')
  })
  it('sans wt : repli cmd.exe start, variable posée avant start (héritée par la nouvelle console)', () => {
    expect(claudeLaunch(p, { skill: 'reprise' }, ctx({ platform: 'win32' }))).toEqual({
      cmd: 'cmd.exe', args: ['/c', 'set', 'NoDefaultCurrentDirectoryInExePath=1&&', 'start', '""', '/D', p, 'cmd.exe', '/k', 'claude', '/reprise'],
    })
  })
  it('skill de plugin : /holohq:catch-up', () => {
    expect(ok(claudeLaunch(p, { skill: 'holohq:catch-up' }, ctx({ platform: 'win32', has: () => true }))).args.at(-1)).toBe('/holohq:catch-up')
  })
  it('chemin avec ; : error', () => {
    for (const has of [() => true, () => false]) {
      const r = claudeLaunch('C:\\a;b', { skill: 'reprise' }, ctx({ platform: 'win32', has }))
      expect(r).toHaveProperty('error')
      expect(r).toMatchObject({ code: 'pathSemicolon' })
    }
  })
  it('repli cmd.exe : métacaractères de cmd refusés (le chemin passe par cmd)', () => {
    for (const bad of ['C:\\R&calc', 'C:\\a|b', 'C:\\a^b', 'C:\\p%OS%q', 'C:\\a<b', 'C:\\a>b', 'C:\\a!b', 'C:\\a"b']) {
      expect(claudeLaunch(bad, { skill: 'reprise' }, ctx({ platform: 'win32' }))).toHaveProperty('error')
    }
  })
  it('avec wt.exe : & accepté (le chemin ne passe pas par cmd)', () => {
    expect(ok(claudeLaunch('C:\\R&D', { skill: 'reprise' }, ctx({ platform: 'win32', has: () => true }))).args[1]).toBe('C:\\R&D')
  })
})

describe('claudeLaunch : darwin', () => {
  it('chemin simple : osascript, Terminal, cd protégé', () => {
    const r = ok(claudeLaunch('/Users/ada/p', { skill: 'reprise' }, ctx({ platform: 'darwin' })))
    expect(r.cmd).toBe('osascript')
    expect(r.args).toHaveLength(2)
    expect(r.args[0]).toBe('-e')
    expect(r.args[1]).toContain('tell application "Terminal"')
    expect(r.args[1]).toContain("cd '/Users/ada/p' && claude /reprise")
  })
  it('chemin piégé : apostrophe, guillemet, $(x) restent dans les apostrophes', () => {
    const r = ok(claudeLaunch(`/Users/ada/My Projects/l'app"$(x)`, { skill: 'reprise' }, ctx({ platform: 'darwin' })))
    const script = r.args[1]
    // Source AppleScript : la barre de '\'' est doublée, le guillemet est échappé.
    expect(script).toContain(`'\\\\''`)
    expect(script).toContain(`\\"$(x)'`)
    // Décodé par AppleScript, le shell reçoit exactement ceci : $(x) entre apostrophes simples.
    expect(appleLiteral(script, 'do script ')).toBe(`cd '/Users/ada/My Projects/l'\\''app"$(x)' && claude /reprise`)
  })
  it('backtick, ; et $VAR restent dans les apostrophes', () => {
    const r = ok(claudeLaunch('/Users/ada/a`id`;b $HOME', { skill: 'reprise' }, ctx({ platform: 'darwin' })))
    expect(appleLiteral(r.args[1], 'do script ')).toBe("cd '/Users/ada/a`id`;b $HOME' && claude /reprise")
  })
  // La commande est tapée dans le shell de l'utilisateur : sous fish, \' et \\ sont des échappements entre apostrophes.
  it('barre oblique inverse refusée (fish : \\\' sortirait des apostrophes)', () => {
    for (const terminal of [null, 'iterm']) {
      const r = claudeLaunch("/Users/ada/x\\'(open -a Calculator)\\'", { skill: 'reprise' }, ctx({ platform: 'darwin', terminal }))
      expect(r).toHaveProperty('error')
      expect(r).toMatchObject({ code: 'pathBackslash' })
      expect(claudeLaunch('/Users/ada/a\\b', { skill: 'reprise' }, ctx({ platform: 'darwin', terminal }))).toHaveProperty('error')
    }
  })
  it('retour à la ligne ou caractère de contrôle : error', () => {
    for (const bad of ['/Users/ada/a\nb', '/Users/ada/a\rb', '/Users/ada/a\x07b', '/Users/ada/a\x7fb']) {
      expect(claudeLaunch(bad, { skill: 'reprise' }, ctx({ platform: 'darwin' }))).toHaveProperty('error')
    }
  })
  it('terminal: iterm → iTerm', () => {
    const r = ok(claudeLaunch('/Users/ada/p', { skill: 'reprise' }, ctx({ platform: 'darwin', terminal: 'iterm' })))
    expect(r.args[1]).toContain('tell application "iTerm"')
    expect(appleLiteral(r.args[1], 'write text ')).toBe("cd '/Users/ada/p' && claude /reprise")
  })
})

describe('claudeLaunch : linux', () => {
  const p = `/home/ada/My Projects/l'app"$(x)`
  it('env.TERMINAL=kitty', () => {
    expect(claudeLaunch(p, { skill: 'reprise' }, ctx({ env: { TERMINAL: 'kitty' } }))).toEqual({ cmd: 'kitty', args: ['--directory', p, 'claude', '/reprise'] })
  })
  it('ctx.terminal prime sur env.TERMINAL', () => {
    expect(claudeLaunch(p, { skill: 'reprise' }, ctx({ terminal: 'alacritty', env: { TERMINAL: 'kitty' }, has: () => true }))).toEqual({
      cmd: 'alacritty', args: ['--working-directory', p, '-e', 'claude', '/reprise'],
    })
  })
  it('has() vrai seulement pour gnome-terminal', () => {
    expect(claudeLaunch(p, { skill: 'reprise' }, ctx({ has: (e) => e === 'gnome-terminal' }))).toEqual({
      cmd: 'gnome-terminal', args: ['--working-directory', p, '--', 'claude', '/reprise'],
    })
  })
  it('konsole et xfce4-terminal (chemin complet reconnu)', () => {
    expect(claudeLaunch(p, { skill: 'reprise' }, ctx({ terminal: 'konsole', has: () => true }))).toEqual({ cmd: 'konsole', args: ['--workdir', p, '-e', 'claude', '/reprise'] })
    expect(claudeLaunch(p, { skill: 'reprise' }, ctx({ terminal: '/usr/bin/xfce4-terminal', has: (e) => e === '/usr/bin/xfce4-terminal' }))).toEqual({
      cmd: '/usr/bin/xfce4-terminal', args: ['--working-directory', p, '-x', 'claude', '/reprise'],
    })
  })
  it('aucun terminal : error', () => {
    expect(claudeLaunch(p, { skill: 'reprise' }, ctx({}))).toMatchObject({ code: 'noTerminal' })
  })
  it('x-terminal-emulator : chemin en argument positionnel, jamais dans la chaîne -c', () => {
    const r = ok(claudeLaunch(p, { skill: 'reprise' }, ctx({ has: (e) => e === 'x-terminal-emulator' })))
    expect(r).toEqual({ cmd: 'x-terminal-emulator', args: ['-e', 'sh', '-c', 'cd "$1" && shift && exec claude "$@"', 'sh', p, '/reprise'] })
    expect(r.args[3]).not.toContain(p)
  })
  it('terminal inconnu : même forme que x-terminal-emulator', () => {
    expect(claudeLaunch(p, { skill: 'reprise' }, ctx({ terminal: 'foot', has: (e) => e === 'foot' }))).toEqual({
      cmd: 'foot', args: ['-e', 'sh', '-c', 'cd "$1" && shift && exec claude "$@"', 'sh', p, '/reprise'],
    })
  })
  it('terminal des réglages introuvable : error explicite (pas de lancement muet)', () => {
    expect(claudeLaunch(p, { skill: 'reprise' }, ctx({ terminal: 'foot', has: (e) => e === 'kitty' }))).toMatchObject({ code: 'terminalNotFound', vars: { terminal: 'foot' } })
  })
})

describe('claudeLaunch : refus communs', () => {
  it('chemin commençant par « - » refusé sur les 3 systèmes', () => {
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      expect(claudeLaunch('-rf', { skill: 'reprise' }, ctx({ platform, terminal: 'kitty', has: () => true }))).toHaveProperty('error')
    }
  })
  it('nom de skill invalide refusé', () => {
    for (const s of ['a b', 'a;b', '-x', 'a:b:c', "a'b", '"', '']) {
      expect(claudeLaunch('/home/ada/p', { skill: s }, ctx({ terminal: 'kitty' }))).toHaveProperty('error')
    }
  })
})

const SID = '123e4567-e89b-12d3-a456-426614174000'
describe('claudeLaunch : resume, continue, prompt', () => {
  const wp = String.raw`C:\Projets\Café x y`
  const wt = ctx({ platform: 'win32', has: () => true })
  const cmdFallback = ctx({ platform: 'win32' })
  const tail = (r: ReturnType<typeof claudeLaunch>, n: number) => ok(r).args.slice(-n)
  it('win32 wt: resume', () => expect(tail(claudeLaunch(wp, { resume: SID }, wt), 3)).toEqual(['claude', '--resume', SID]))
  it('win32 wt: continue', () => expect(tail(claudeLaunch(wp, { continue: true }, wt), 2)).toEqual(['claude', '--continue']))
  it('win32 wt: prompt', () => expect(tail(claudeLaunch(wp, { prompt: NEW_SKILL_PROMPT.fr }, wt), 2)).toEqual(['claude', NEW_SKILL_PROMPT.fr]))
  it('win32 cmd fallback: resume, continue, prompt', () => {
    expect(tail(claudeLaunch(wp, { resume: SID }, cmdFallback), 3)).toEqual(['claude', '--resume', SID])
    expect(tail(claudeLaunch(wp, { continue: true }, cmdFallback), 2)).toEqual(['claude', '--continue'])
    expect(tail(claudeLaunch(wp, { prompt: NEW_SKILL_PROMPT.fr }, cmdFallback), 2)).toEqual(['claude', NEW_SKILL_PROMPT.fr])
  })
  it('darwin Terminal and iTerm: resume', () => {
    for (const terminal of [null, 'iterm']) {
      const r = ok(claudeLaunch('/Users/ada/p', { resume: SID }, ctx({ platform: 'darwin', terminal })))
      expect(r.args[1]).toContain(`claude --resume ${SID}`)
    }
  })
  it('darwin: prompt goes through shellQuote', () => {
    const r = ok(claudeLaunch('/Users/ada/p', { prompt: NEW_SKILL_PROMPT.fr }, ctx({ platform: 'darwin' })))
    const cmd = appleLiteral(r.args[1], 'do script ')
    const esc = String.raw`'\''`
    expect(cmd).toContain(`qu${esc}il`)
    expect(cmd).toBe(`cd '/Users/ada/p' && claude '${NEW_SKILL_PROMPT.fr.replace(/'/g, esc)}'`)
  })
  it('linux terminals: resume as separate arguments', () => {
    const lp = '/home/ada/p'
    const cases: Array<[string, string[]]> = [
      ['gnome-terminal', ['--working-directory', lp, '--', 'claude', '--resume', SID]],
      ['konsole', ['--workdir', lp, '-e', 'claude', '--resume', SID]],
      ['xfce4-terminal', ['--working-directory', lp, '-x', 'claude', '--resume', SID]],
      ['kitty', ['--directory', lp, 'claude', '--resume', SID]],
      ['alacritty', ['--working-directory', lp, '-e', 'claude', '--resume', SID]],
    ]
    for (const [t, args] of cases) expect(claudeLaunch(lp, { resume: SID }, ctx({ terminal: t, has: () => true }))).toEqual({ cmd: t, args })
  })
  it('linux sh fallback', () => {
    expect(claudeLaunch('/home/ada/p', { resume: SID }, ctx({ terminal: 'foot', has: () => true }))).toEqual({
      cmd: 'foot', args: ['-e', 'sh', '-c', 'cd "$1" && shift && exec claude "$@"', 'sh', '/home/ada/p', '--resume', SID],
    })
  })
  it('resume path with spaces, accents and apostrophe stays one argument', () => {
    const w = String.raw`C:\Projets\Café l'app x`
    expect(w).toContain('\\Projets\\')
    expect(ok(claudeLaunch(w, { resume: SID }, wt)).args[1]).toBe(w)
    const l = "/home/ada/Café l'app x"
    expect(ok(claudeLaunch(l, { resume: SID }, ctx({ terminal: 'kitty', has: () => true }))).args[1]).toBe(l)
  })
  it('rejects non-UUID resume id', () => {
    for (const bad of ['../x', '--help', 'abc']) expect(claudeLaunch('/home/ada/p', { resume: bad }, ctx({ terminal: 'kitty', has: () => true }))).toMatchObject({ code: 'sessionIdInvalid' })
  })
  it('rejects prompt with metacharacter', () => {
    for (const bad of ['a & b', 'a;b']) expect(claudeLaunch('/home/ada/p', { prompt: bad }, ctx({ terminal: 'kitty', has: () => true }))).toMatchObject({ code: 'promptInvalid' })
  })
})

describe('editorLaunch', () => {
  it('win32 + code : cmd.exe /c (shim .cmd)', () => {
    expect(editorLaunch('C:\\Projets\\a b', 'code', 'win32')).toEqual({ cmd: 'cmd.exe', args: ['/c', 'code', 'C:\\Projets\\a b'] })
  })
  it('win32 + .exe : lancé directement', () => {
    expect(editorLaunch('C:\\Projets\\R&D', 'C:\\Tools\\Code.exe', 'win32')).toEqual({ cmd: 'C:\\Tools\\Code.exe', args: ['C:\\Projets\\R&D'] })
  })
  it('win32 via cmd.exe : métacaractères de cmd refusés', () => {
    for (const bad of ['C:\\R&calc', 'C:\\p%OS%q', 'C:\\a!b', 'C:\\a^b', 'C:\\a|b', 'C:\\a"b']) {
      expect(editorLaunch(bad, 'code', 'win32')).toHaveProperty('error')
    }
  })
  it('linux + code', () => {
    expect(editorLaunch('/home/ada/p', 'code', 'linux')).toEqual({ cmd: 'code', args: ['/home/ada/p'] })
  })
  it('chemin commençant par « - » refusé', () => {
    expect(editorLaunch('--help', 'code', 'linux')).toHaveProperty('error')
  })
})

describe('pathLookup', () => {
  // Un PATH POSIX (séparateur `:`) ne peut pas contenir un chemin à lettre de lecteur : `C:\…\bin` y devient
  // `C` + `\…\bin`, résolu sur le lecteur courant. Ce cas est donc testé sur un hôte POSIX seulement.
  it.skipIf(process.platform === 'win32')('trouve un exécutable dans PATH (POSIX)', async () => {
    const bin = join(root, 'bin-posix')
    await mkdir(join(bin, 'dir'), { recursive: true })
    await writeFile(join(bin, 'kitty'), '')
    const lin = pathLookup({ PATH: bin }, 'linux')
    expect(lin('kitty')).toBe(true)
    expect(lin('konsole')).toBe(false)
    expect(lin('dir')).toBe(false)
  })
  it('trouve un exécutable dans PATH, avec PATHEXT sous Windows', async () => {
    const bin = join(root, 'bin')
    await mkdir(bin, { recursive: true })
    await writeFile(join(bin, 'wt.exe'), '')
    await writeFile(join(bin, 'code.cmd'), '')
    const win = pathLookup({ Path: bin, PATHEXT: '.COM;.EXE;.CMD' }, 'win32')
    expect(win('wt.exe')).toBe(true)
    expect(win('code')).toBe(true)
    expect(win('konsole')).toBe(false)
    expect(pathLookup({}, 'linux')('kitty')).toBe(false)
  })
  it('chemin d’exécutable : vérifié tel quel (PATHEXT en plus sous Windows)', async () => {
    const bin = join(root, 'bin2')
    await mkdir(bin, { recursive: true })
    await writeFile(join(bin, 'myeditor'), '')
    await writeFile(join(bin, 'Code.exe'), '')
    const lin = pathLookup({}, 'linux')
    expect(lin(join(bin, 'myeditor'))).toBe(true)
    expect(lin(join(bin, 'absent'))).toBe(false)
    expect(lin(bin)).toBe(false)
    const win = pathLookup({ PATHEXT: '.EXE' }, 'win32')
    expect(win(join(bin, 'Code.exe'))).toBe(true)
    expect(win(join(bin, 'Code'))).toBe(true)
    expect(win(join(bin, 'absent.exe'))).toBe(false)
  })
  it('sous Windows, PATHEXT est aussi essayé en minuscules (.CMD trouve tool.cmd)', async () => {
    const bin = join(root, 'bin3')
    await mkdir(bin, { recursive: true })
    await writeFile(join(bin, 'tool.cmd'), '')
    const win = pathLookup({ PATH: bin, PATHEXT: '.CMD' }, 'win32')
    expect(win('tool')).toBe(true)
  })
})

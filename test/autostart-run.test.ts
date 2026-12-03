import { describe, expect, it } from 'vitest'
import { createApp, type Deps } from '../server/app.js'
import { makeExec, runAutostart, type AutostartDeps } from '../server/autostartRun.js'
import { TEST_CONFIG, TEST_SETUP } from './helpers/config.js'

function sim(over: Partial<AutostartDeps> = {}) {
  const calls: string[] = []
  const written: Array<{ path: string; content: string }> = []
  const removed: string[] = []
  const deps: AutostartDeps = {
    platform: 'darwin',
    env: { PATH: '/usr/bin' },
    home: '/Users/ada',
    node: '/usr/bin/node',
    entry: '/opt/h/dist/server/server/index.js',
    pkg: '/opt/h',
    exec: async (cmd, args) => {
      calls.push([cmd, ...args].join(' '))
      return { stdout: '' }
    },
    fs: {
      mkdir: async () => {},
      writeFile: async (path, content) => void written.push({ path, content }),
      rm: async (path) => void removed.push(path),
    },
    has: () => true,
    ...over,
  }
  return { deps, calls, written, removed }
}

describe('runAutostart', () => {
  it('darwin on : écrit le plist puis launchctl load -w', async () => {
    const s = sim()
    const r = await runAutostart('on', s.deps)
    expect(r.ok).toBe(true)
    expect(s.written.map((f) => f.path)).toEqual(['/Users/ada/Library/LaunchAgents/dev.holohq.plist'])
    expect(s.calls).toEqual(['launchctl load -w /Users/ada/Library/LaunchAgents/dev.holohq.plist'])
  })
  it('on refuse depuis le cache npx (deux séparateurs), off reste permis', async () => {
    for (const pkg of ['/home/ada/.npm/_npx/abc123/node_modules/holohq', 'C:\\Users\\ada\\AppData\\Local\\npm-cache\\_npx\\abc\\node_modules\\holohq']) {
      const s = sim({ pkg })
      const r = await runAutostart('on', s.deps)
      expect(r.ok).toBe(false)
      expect(r.ok === false && r.detail).toContain('npm i -g holohq')
      expect(s.written).toEqual([])
      expect(s.calls).toEqual([])
    }
    expect((await runAutostart('off', sim({ pkg: '/x/_npx/y' }).deps)).ok).toBe(true)
  })
  it('win32 on : installe la tâche puis la lance tout de suite', async () => {
    const s = sim({ platform: 'win32', pkg: String.raw`C:\h`, home: String.raw`C:\Users\ada` })
    const r = await runAutostart('on', s.deps)
    expect(r.ok).toBe(true)
    expect(s.calls).toHaveLength(2)
    expect(s.calls[0]).toContain('-Install -TaskName HoloHQ')
    expect(s.calls[1]).toBe('schtasks /Run /TN HoloHQ')
    expect(r.steps.at(-1)).toBe('Autostart enabled.')
  })
  it('win32 on : un échec du lancement immédiat n’annule pas l’activation (la tâche est enregistrée)', async () => {
    const s = sim({
      platform: 'win32',
      pkg: String.raw`C:\h`,
      home: String.raw`C:\Users\ada`,
      exec: async (cmd) => {
        if (cmd === 'schtasks') throw new Error('access denied')
        return { stdout: '' }
      },
    })
    const r = await runAutostart('on', s.deps)
    expect(r.ok).toBe(true)
    expect(r.steps.join('\n')).toContain('Could not start HoloHQ now (access denied); it will start at next logon.')
  })
  it('win32 off : ne lance rien', async () => {
    const s = sim({ platform: 'win32', pkg: String.raw`C:\h`, home: String.raw`C:\Users\ada` })
    await runAutostart('off', s.deps)
    expect(s.calls.some((c) => c.startsWith('schtasks'))).toBe(false)
  })
  it('darwin off : décharge puis supprime le plist', async () => {
    const s = sim()
    const r = await runAutostart('off', s.deps)
    expect(r.ok).toBe(true)
    expect(s.calls).toEqual(['launchctl unload /Users/ada/Library/LaunchAgents/dev.holohq.plist'])
    expect(s.removed).toEqual(['/Users/ada/Library/LaunchAgents/dev.holohq.plist'])
  })
  it('linux sans systemctl : seulement le .desktop, aucune commande', async () => {
    const s = sim({ platform: 'linux', home: '/home/ada', has: (e) => e !== 'systemctl' })
    const r = await runAutostart('on', s.deps)
    expect(r.ok).toBe(true)
    expect(s.written.map((f) => f.path)).toEqual(['/home/ada/.config/autostart/holohq.desktop'])
    expect(s.calls).toEqual([])
  })
  it('exec qui échoue : autostartFailed avec le détail', async () => {
    const s = sim({ exec: async () => { throw new Error('launchctl: not found') } })
    const r = await runAutostart('on', s.deps)
    expect(r).toMatchObject({ ok: false, code: 'autostartFailed', detail: 'launchctl: not found' })
  })
  it('off : une commande qui échoue est ignorée, les fichiers sont quand même retirés', async () => {
    const s = sim({ exec: async () => { throw new Error('not loaded') } })
    const r = await runAutostart('off', s.deps)
    expect(r.ok).toBe(true)
    expect(s.removed).toHaveLength(1)
  })
})

describe('échec de on', () => {
  it('retire les fichiers déjà écrits et renvoie ok:false', async () => {
    const s = sim({ platform: 'linux', home: '/home/ada', exec: async () => { throw new Error('systemctl failed') } })
    const r = await runAutostart('on', s.deps)
    expect(r.ok).toBe(false)
    expect(s.written.length).toBeGreaterThan(0)
    expect(s.removed.sort()).toEqual(s.written.map((f) => f.path).sort())
  })
})

describe('makeExec', () => {
  it('passe windowsHide et un délai à execFile', async () => {
    let seen: unknown
    const exec = makeExec((_c, _a, opts, cb) => { seen = opts; cb(null, 'out') })
    expect(await exec('x', [])).toEqual({ stdout: 'out' })
    expect(seen).toEqual({ windowsHide: true, timeout: 30000 })
  })
  it('rejette sur erreur', async () => {
    const exec = makeExec((_c, _a, _o, cb) => cb(new Error('nope'), ''))
    await expect(exec('x', [])).rejects.toThrow('nope')
  })
})

function makeApp(runAutostartFn: Deps['runAutostart']) {
  const deps: Deps = {
    config: { ...TEST_CONFIG, allowedOrigins: ['http://localhost:4242'] },
    setup: TEST_SETUP,
    run: async () => ({ stdout: '', stderr: '', code: 0 }),
    now: () => new Date(),
    spawnDetached: () => {},
    runAutostart: runAutostartFn,
  }
  return createApp(deps)
}
const H = { Host: 'localhost:4242' }
const P = { ...H, 'X-HoloHQ': '1', Origin: 'http://localhost:4242', 'Content-Type': 'application/json' }

describe('POST /api/autostart', () => {
  it('sans X-HoloHQ : refusé, rien n\'est lancé', async () => {
    let n = 0
    const app = makeApp(async () => { n++; return { ok: true, steps: [] } })
    const res = await app.request('/api/autostart', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: '{"enabled":true}' })
    expect(res.status).toBe(403)
    expect(n).toBe(0)
  })
  it('enabled non booléen : 400', async () => {
    const app = makeApp(async () => ({ ok: true, steps: [] }))
    const res = await app.request('/api/autostart', { method: 'POST', headers: P, body: '{"enabled":"x"}' })
    expect(res.status).toBe(400)
  })
  it('enabled true : on, 200 { ok: true }', async () => {
    const modes: string[] = []
    const app = makeApp(async (m) => { modes.push(m); return { ok: true, steps: [] } })
    const res = await app.request('/api/autostart', { method: 'POST', headers: P, body: '{"enabled":true}' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    await app.request('/api/autostart', { method: 'POST', headers: P, body: '{"enabled":false}' })
    expect(modes).toEqual(['on', 'off'])
  })
  it('échec : 500 autostartFailed', async () => {
    const app = makeApp(async () => ({ ok: false, code: 'autostartFailed', detail: 'boom', steps: [] }))
    const res = await app.request('/api/autostart', { method: 'POST', headers: P, body: '{"enabled":true}' })
    expect(res.status).toBe(500)
    expect(await res.json()).toMatchObject({ code: 'autostartFailed', vars: { detail: 'boom' } })
  })
})

import { describe, it, expect } from 'vitest'
import { autostartPlan, forSystemd } from '../server/autostart'

const base = { node: '/usr/bin/node', entry: '/opt/h/dist/server/server/index.js', home: '/home/ada', env: {} as NodeJS.ProcessEnv, pkg: '/opt/h' }

describe('autostartPlan darwin', () => {
  const p = autostartPlan('darwin', { ...base, home: '/Users/ada' })
  it('écrit le plist LaunchAgent', () => {
    expect(p.files).toHaveLength(1)
    expect(p.files[0].path).toBe('/Users/ada/Library/LaunchAgents/dev.holohq.plist')
    const c = p.files[0].content
    expect(c).toContain('<string>dev.holohq</string>')
    expect(c).toContain('<string>/usr/bin/node</string>')
    expect(c).toContain('<string>/opt/h/dist/server/server/index.js</string>')
    expect(c).toMatch(/<key>RunAtLoad<\/key>\s*<true\/>/)
  })
  it('charge puis décharge', () => {
    expect(p.commands).toEqual([{ cmd: 'launchctl', args: ['load', '-w', p.files[0].path] }])
    expect(p.remove).toEqual({ files: [p.files[0].path], commands: [{ cmd: 'launchctl', args: ['unload', p.files[0].path] }] })
  })
  it('échappe le XML dans le plist', () => {
    const q = autostartPlan('darwin', { ...base, home: '/Users/ada', entry: '/opt/My App & <x>/index.js' })
    const c = q.files[0].content
    expect(c).toContain('<string>/opt/My App &amp; &lt;x&gt;/index.js</string>')
  })
  it('reprend le PATH du shell (launchd ne donne que /usr/bin:/bin…), échappé', () => {
    const q = autostartPlan('darwin', { ...base, home: '/Users/ada', env: { PATH: '/opt/homebrew/bin:/Users/ada/.local/bin:/a&b<c>' } })
    const c = q.files[0].content.replace(/\s+/g, '')
    expect(c).toContain('<key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/Users/ada/.local/bin:/a&amp;b&lt;c&gt;</string></dict>')
  })
  it('sans PATH, pas de EnvironmentVariables', () => {
    expect(p.files[0].content).not.toContain('EnvironmentVariables')
  })
  it('PATH avec caractère de contrôle : refusé', () => {
    expect(() => autostartPlan('darwin', { ...base, env: { PATH: '/bin\n/x' } })).toThrow()
  })
})

describe('autostartPlan linux', () => {
  const p = autostartPlan('linux', base)
  it('écrit le service systemd utilisateur', () => {
    const f = p.files.find(x => x.path === '/home/ada/.config/systemd/user/holohq.service')!
    expect(f.content).toContain('ExecStart=/usr/bin/node /opt/h/dist/server/server/index.js')
    expect(f.content).toContain('Restart=on-failure')
    expect(p.commands).toEqual([{ cmd: 'systemctl', args: ['--user', 'enable', '--now', 'holohq.service'] }])
  })
  it('lié à la session graphique (DISPLAY, WAYLAND_DISPLAY, DBus disponibles)', () => {
    const c = p.files[0].content
    expect(c).toContain('After=graphical-session.target')
    expect(c).toContain('PartOf=graphical-session.target')
    expect(c).toContain('WantedBy=graphical-session.target')
    expect(c).not.toContain('default.target')
  })
  it('reprend le PATH du shell, échappé pour systemd', () => {
    const q = autostartPlan('linux', { ...base, env: { PATH: String.raw`/home/ada/.local/bin:/usr/bin:/o"d%d\x$y` } })
    expect(q.files[0].content).toContain(String.raw`Environment="PATH=/home/ada/.local/bin:/usr/bin:/o\"d%%d\\x$y"`)
    expect(p.files[0].content).not.toContain('Environment=')
    expect(() => autostartPlan('linux', { ...base, env: { PATH: '/bin\n/x' } })).toThrow()
  })
  it('prévoit le .desktop de secours', () => {
    const f = p.files.find(x => x.path === '/home/ada/.config/autostart/holohq.desktop')!
    expect(f.content).toContain('Exec=/usr/bin/node /opt/h/dist/server/server/index.js')
  })
  it('respecte XDG_CONFIG_HOME', () => {
    const q = autostartPlan('linux', { ...base, env: { XDG_CONFIG_HOME: '/x/cfg' } })
    expect(q.files.map(f => f.path)).toContain('/x/cfg/systemd/user/holohq.service')
  })
  it('met entre guillemets un chemin avec espace', () => {
    const q = autostartPlan('linux', { ...base, entry: '/opt/my app/index.js' })
    expect(q.files[0].content).toContain('ExecStart=/usr/bin/node "/opt/my app/index.js"')
    expect(q.files[1].content).toContain('Exec=/usr/bin/node "/opt/my app/index.js"')
  })
  it('neutralise % et $ dans le service', () => {
    const q = autostartPlan('linux', { ...base, entry: '/opt/a%b$c/index.js' })
    expect(q.files[0].content).toContain('ExecStart=/usr/bin/node "/opt/a%%b$$c/index.js"')
  })
  it('sans systemctl, ne garde que le .desktop', () => {
    const r = forSystemd(p, false)
    expect(r.files.map(f => f.path)).toEqual(['/home/ada/.config/autostart/holohq.desktop'])
    expect(r.commands).toEqual([])
    expect(r.remove.commands).toEqual([])
    const s = forSystemd(p, true)
    expect(s.files.map(f => f.path)).toEqual(['/home/ada/.config/systemd/user/holohq.service'])
    expect(s.remove.files).toContain('/home/ada/.config/autostart/holohq.desktop')
  })
})

describe('autostartPlan win32', () => {
  const ctx = {
    node: String.raw`C:\Program Files\nodejs\node.exe`,
    entry: String.raw`C:\Apps\holo hq\dist\server\server\index.js`,
    home: String.raw`C:\Users\ada`,
    env: {} as NodeJS.ProcessEnv,
    pkg: String.raw`C:\Apps\holo hq`,
  }
  const script = String.raw`C:\Apps\holo hq\scripts\autostart.ps1`
  const p = autostartPlan('win32', ctx)
  it('lance le script PowerShell, un argument par valeur', () => {
    expect(p.files).toEqual([])
    expect(p.commands).toEqual([{ cmd: 'powershell', args: [
      '-ExecutionPolicy', 'Bypass', '-File', script,
      '-Install', '-TaskName', 'HoloHQ', '-Node', ctx.node, '-Entry', ctx.entry,
    ] }])
  })
  it('lance la tâche tout de suite après l’avoir installée (sinon rien avant la prochaine ouverture de session)', () => {
    expect(p.start).toEqual([{ cmd: 'schtasks', args: ['/Run', '/TN', 'HoloHQ'] }])
  })
  it('macOS et systemd démarrent déjà le serveur (RunAtLoad, enable --now) : rien de plus à lancer', () => {
    expect(autostartPlan('darwin', { ...ctx, home: '/Users/ada' }).start).toEqual([])
    expect(autostartPlan('linux', { ...ctx, home: '/home/ada' }).start).toEqual([])
  })
  it('supprime la tâche HoloHQ', () => {
    expect(p.remove.files).toEqual([])
    expect(p.remove.commands[0].args).toEqual(['-ExecutionPolicy', 'Bypass', '-File', script, '-Remove', '-TaskName', 'HoloHQ'])
  })
})

import { posix, win32 } from 'node:path'

export type Cmd = { cmd: string; args: string[] }
export type AutostartPlan = {
  files: Array<{ path: string; content: string }>
  commands: Cmd[]
  /**
   * Lancement immédiat, quand `commands` se contente d'enregistrer le démarrage (Windows). Sans danger si HoloHQ
   * tourne déjà : la nouvelle instance voit l'ancienne sur le port et s'arrête.
   */
  start: Cmd[]
  remove: { files: string[]; commands: Cmd[] }
}
export type AutostartCtx = {
  node: string
  entry: string
  home: string
  env: NodeJS.ProcessEnv
  /** Racine du paquet (là où vit scripts/autostart.ps1), utilisée sous Windows. */
  pkg?: string
}

export const WINDOWS_TASK = 'HoloHQ'
const LABEL = 'dev.holohq'
const SAFE = /^[A-Za-z0-9_\-./:@+=,]+$/

function xml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function noControl(s: string): string {
  if (/[\x00-\x1f]/.test(s)) throw new Error(`Path refused (control character): ${JSON.stringify(s)}`)
  return s
}

/** Argument d'une ligne ExecStart= de systemd : % et $ doublés, guillemets si nécessaire. */
function systemdArg(s: string): string {
  const v = noControl(s).replace(/%/g, '%%').replace(/\$/g, '$$$$')
  return SAFE.test(s) ? v : `"${v.replace(/[\\"]/g, m => '\\' + m)}"`
}

/** Valeur d'une ligne Environment="…" de systemd : % doublé (spécificateurs), \ et " échappés ; $ n'y est pas développé. */
function systemdEnvValue(s: string): string {
  return noControl(s).replace(/%/g, '%%').replace(/[\\"]/g, m => '\\' + m)
}

/** Argument d'une ligne Exec= d'un .desktop (spec Desktop Entry). */
function desktopArg(s: string): string {
  noControl(s)
  if (SAFE.test(s)) return s
  const quoted = s.replace(/[\\"`$]/g, m => '\\' + m).replace(/%/g, '%%')
  return `"${quoted}"`.replace(/\\/g, m => m + m)
}

export function autostartPlan(platform: NodeJS.Platform, ctx: AutostartCtx): AutostartPlan {
  const { node, entry, home, env } = ctx
  if (platform === 'win32') {
    const script = win32.join(ctx.pkg ?? '', 'scripts', 'autostart.ps1')
    const base = ['-ExecutionPolicy', 'Bypass', '-File', script]
    return {
      files: [],
      commands: [{ cmd: 'powershell', args: [...base, '-Install', '-TaskName', WINDOWS_TASK, '-Node', node, '-Entry', entry] }],
      start: [{ cmd: 'schtasks', args: ['/Run', '/TN', WINDOWS_TASK] }],
      remove: { files: [], commands: [{ cmd: 'powershell', args: [...base, '-Remove', '-TaskName', WINDOWS_TASK] }] },
    }
  }
  // launchd et systemd démarrent le serveur avec un PATH minimal (gh, code, claude introuvables) :
  // on fige celui du shell qui lance `autostart on`.
  const shellPath = env.PATH ? noControl(env.PATH) : null
  if (platform === 'darwin') {
    const path = posix.join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`)
    const envVars =
      shellPath === null
        ? ''
        : `  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${xml(shellPath)}</string>
  </dict>
`
    const content = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(node)}</string>
    <string>${xml(entry)}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
${envVars}</dict>
</plist>
`
    return {
      files: [{ path, content }],
      commands: [{ cmd: 'launchctl', args: ['load', '-w', path] }],
      start: [],
      remove: { files: [path], commands: [{ cmd: 'launchctl', args: ['unload', path] }] },
    }
  }
  const cfg = env.XDG_CONFIG_HOME || posix.join(home, '.config')
  const service = posix.join(cfg, 'systemd', 'user', 'holohq.service')
  const desktop = posix.join(cfg, 'autostart', 'holohq.desktop')
  const envLine = shellPath === null ? '' : `Environment="PATH=${systemdEnvValue(shellPath)}"\n`
  return {
    files: [
      {
        path: service,
        // Lié à la session graphique : DISPLAY, WAYLAND_DISPLAY et DBus y sont définis (ouverture du terminal, de l'éditeur).
        content: `[Unit]
Description=HoloHQ
After=graphical-session.target
PartOf=graphical-session.target

[Service]
${envLine}ExecStart=${systemdArg(node)} ${systemdArg(entry)}
Restart=on-failure

[Install]
WantedBy=graphical-session.target
`,
      },
      {
        path: desktop,
        content: `[Desktop Entry]
Type=Application
Name=HoloHQ
Exec=${desktopArg(node)} ${desktopArg(entry)}
Terminal=false
`,
      },
    ],
    commands: [{ cmd: 'systemctl', args: ['--user', 'enable', '--now', 'holohq.service'] }],
    start: [],
    remove: { files: [service, desktop], commands: [{ cmd: 'systemctl', args: ['--user', 'disable', '--now', 'holohq.service'] }] },
  }
}

/** Linux : avec systemctl on garde le service, sinon seulement le .desktop de secours. */
export function forSystemd(plan: AutostartPlan, hasSystemctl: boolean): AutostartPlan {
  const isDesktop = (p: string) => p.endsWith('.desktop')
  if (hasSystemctl) {
    return { ...plan, files: plan.files.filter(f => !isDesktop(f.path)) }
  }
  return {
    files: plan.files.filter(f => isDesktop(f.path)),
    commands: [],
    start: [],
    remove: { files: plan.remove.files, commands: [] },
  }
}

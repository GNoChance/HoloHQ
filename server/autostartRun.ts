import { dirname } from 'node:path'
import type { ErrorCode } from '../shared/errors.js'
import { autostartPlan, forSystemd, type Cmd } from './autostart.js'

export interface AutostartDeps {
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  home: string
  node: string
  entry: string
  pkg: string
  exec: (cmd: string, args: string[]) => Promise<{ stdout: string }>
  fs: {
    mkdir: (path: string) => Promise<void>
    writeFile: (path: string, content: string) => Promise<void>
    rm: (path: string) => Promise<void>
  }
  has: (exe: string) => boolean
}

export type AutostartResult =
  | { ok: true; steps: string[] }
  | { ok: false; code: ErrorCode; detail: string; steps: string[] }

/** Active (`on`) ou retire (`off`) le démarrage automatique ; `steps` est le journal anglais (utilisé par le CLI). */
export async function runAutostart(mode: 'on' | 'off', deps: AutostartDeps): Promise<AutostartResult> {
  const steps: string[] = []
  const written: string[] = []
  const runCmd = async (c: Cmd): Promise<void> => {
    steps.push(`> ${[c.cmd, ...c.args].join(' ')}`)
    const { stdout } = await deps.exec(c.cmd, c.args)
    if (stdout.trim()) steps.push(stdout.trim())
  }
  if (mode === 'on' && deps.pkg.split(/[\\/]/).includes('_npx')) {
    return { ok: false, code: 'autostartFailed', detail: 'holohq is running from the npx cache, which is temporary. Run "npm i -g holohq" first, then "holohq autostart on".', steps }
  }
  try {
    const { platform } = deps
    let plan = autostartPlan(platform, { node: deps.node, entry: deps.entry, home: deps.home, env: deps.env, pkg: deps.pkg })
    if (platform !== 'win32' && platform !== 'darwin') plan = forSystemd(plan, deps.has('systemctl'))
    if (mode === 'on') {
      for (const f of plan.files) {
        steps.push(`Writing ${f.path}`)
        await deps.fs.mkdir(dirname(f.path))
        await deps.fs.writeFile(f.path, f.content)
        written.push(f.path)
      }
      for (const c of plan.commands) await runCmd(c)
      // Le démarrage est enregistré : un échec du lancement immédiat ne l'annule pas.
      for (const c of plan.start) {
        try {
          await runCmd(c)
        } catch (e) {
          steps.push(`Could not start HoloHQ now (${e instanceof Error ? e.message : String(e)}); it will start at next logon.`)
        }
      }
      steps.push('Autostart enabled.')
    } else {
      for (const c of plan.remove.commands) {
        try {
          await runCmd(c)
        } catch (e) {
          steps.push(`Ignored: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
      for (const p of plan.remove.files) {
        steps.push(`Removing ${p}`)
        await deps.fs.rm(p)
      }
      steps.push('Autostart disabled.')
    }
    return { ok: true, steps }
  } catch (e) {
    // Échec de `on` : on retire ce qu'on a écrit, pour qu'un démarrage « raté » ne se charge pas à la prochaine ouverture de session.
    if (mode === 'on') for (const p of written) await deps.fs.rm(p).catch(() => {})
    return { ok: false, code: 'autostartFailed', detail: e instanceof Error ? e.message : String(e), steps }
  }
}

/** execFile sans shell, sans fenêtre console, avec délai maximal (la requête ne reste jamais suspendue). */
export function makeExec(execFileFn: (cmd: string, args: string[], opts: { windowsHide: boolean; timeout: number }, cb: (err: Error | null, stdout: string) => void) => unknown): AutostartDeps['exec'] {
  return (cmd, args) =>
    new Promise((resolve, reject) => {
      execFileFn(cmd, args, { windowsHide: true, timeout: 30000 }, (err, stdout) => (err ? reject(err) : resolve({ stdout: String(stdout) })))
    })
}

/** Dépendances réelles (le CLI et le serveur) : execFile sans shell, vrai système de fichiers. */
export async function realAutostartDeps(): Promise<AutostartDeps> {
  const [{ execFile }, { mkdir, rm, writeFile }, { homedir }, { pathLookup }, { pkgPath, pkgRoot }] = await Promise.all([
    import('node:child_process'),
    import('node:fs/promises'),
    import('node:os'),
    import('./launch.js'),
    import('./paths.js'),
  ])
  return {
    platform: process.platform,
    env: process.env,
    home: homedir(),
    node: process.execPath,
    entry: pkgPath('dist/server/server/index.js'),
    pkg: pkgRoot(),
    exec: makeExec(execFile as Parameters<typeof makeExec>[0]),
    fs: {
      mkdir: async (p) => void (await mkdir(p, { recursive: true })),
      writeFile: (p, c) => writeFile(p, c, 'utf8'),
      rm: (p) => rm(p, { force: true }),
    },
    has: pathLookup(process.env, process.platform),
  }
}

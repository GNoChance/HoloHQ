import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { realAutostartDeps, runAutostart } from './autostartRun.js'
import { createApp, type Deps } from './app.js'
import { openBrowser } from './browser.js'
import { createFloorReader } from './claude/floor.js'
import { claudeProjectsRoot, createHistoryReader } from './claude/history.js'
import { configPath, loadConfig, localeLang, portFromEnv } from './config.js'
import { DEMO_PORT } from './demo/config.js'
import { demoDeps } from './demo/deps.js'
import type { DemoRun } from './demo/run.js'
import { run } from './exec.js'
import { dataDir, pkgPath } from './paths.js'
import { preloadAll } from './preload.js'
import { startToolsDetection } from './routes/setup.js'
import { detectOwner } from './setup/tools.js'
import { readStatic } from './static.js'

export type StartOptions = { demo: boolean; open: boolean; port: number | null; lang: 'en' | 'fr' | null; dev: boolean }
export type StartResult = { port: number; url: string; reused: boolean }
/** Qui écoute sur un port : HoloHQ (normal ou démo), autre chose, ou personne. */
export type Probe = 'holohq' | 'holohq-demo' | 'other' | 'free'

export { DEMO_PORT }

/** Sonde `/api/health` : seule une réponse `{ ok: true, app: 'holohq' }` est une instance HoloHQ ; `demo` donne son mode. */
export async function probeHoloHQ(port: number): Promise<Probe> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
      headers: { Host: `localhost:${port}` },
      signal: AbortSignal.timeout(1000),
    })
    const body = (await res.json()) as { ok?: unknown; app?: unknown; demo?: unknown }
    if (!res.ok || body?.ok !== true || body.app !== 'holohq') return 'other'
    return body.demo === true ? 'holohq-demo' : 'holohq'
  } catch (e) {
    const code = (e as { cause?: { code?: string } }).cause?.code
    return code === 'ECONNREFUSED' ? 'free' : 'other'
  }
}

export type StartDeps = {
  probe: (port: number) => Promise<Probe>
  openUrl: (url: string) => void
  listen: (opts: StartOptions, port: number) => Promise<void>
  log: (msg: string) => void
}

const logDir = dataDir(process.env, process.platform, homedir())
const logFile = join(logDir, 'holohq.log')
/** En démo, rien n'est écrit sur le disque, pas même le log : la console seulement. */
let logToFile = true

/** Log console + fichier holohq.log (sauf en démo) ; aussi utilisé par server/index.ts. */
export function log(msg: string): void {
  const line = `${new Date().toISOString()} ${msg}`
  console.log(line)
  if (!logToFile) return
  try {
    mkdirSync(logDir, { recursive: true })
    appendFileSync(logFile, line + '\n')
  } catch {
    // le log fichier est best-effort
  }
}

/** Dépendances réelles : config de l'utilisateur, vraies commandes, vrais lancements. */
function realDepsFor(opts: StartOptions, port: number): Deps {
  const file = configPath(process.env, process.platform, homedir())
  const { config, firstRun, configError } = loadConfig(file, {
    dev: opts.dev,
    home: homedir(),
    exists: existsSync,
    port,
    locale: Intl.DateTimeFormat().resolvedOptions().locale,
  })
  if (configError) log(`Unreadable config, using defaults : ${configError}`)
  const now = () => new Date()
  return {
    config,
    setup: { file, firstRun, configError },
    run,
    now,
    // Un seul lecteur par processus : il garde un cache par fichier.
    conversations: createHistoryReader({ root: claudeProjectsRoot(process.env, homedir()), platform: process.platform, now }),
    floor: createFloorReader({ root: claudeProjectsRoot(process.env, homedir()), now }),
    spawnDetached: (cmd, args, cwd) => {
      const child = spawn(cmd, args, { cwd, detached: true, stdio: 'ignore', windowsHide: false })
      child.on('error', (e) => log(`Launch failed (${cmd}): ${e.message}`))
      child.unref()
    },
    runAutostart: async (mode) => runAutostart(mode, await realAutostartDeps()),
  }
}

/** À l'arrêt de la démo : le nombre de commandes restées sans réponse (aucune n'a été exécutée). */
function logMissesOnExit(run: DemoRun): void {
  process.once('exit', () => {
    const distinct = [...new Set(run.misses)]
    log(`Demo stopped: ${run.misses.length} unanswered command(s)${distinct.length ? ` : ${distinct.join(' | ')}` : ''}`)
  })
  // Sans ces gestionnaires, Ctrl+C tuerait le processus sans passer par 'exit'.
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => process.exit(0))
}

/** Démarre réellement le serveur sur `port` ; résout une fois à l'écoute. */
async function listen(opts: StartOptions, port: number): Promise<void> {
  // Démo : config en mémoire (jamais le fichier de l'utilisateur), faux run, faux scanner, écritures bloquées.
  const demo = opts.demo ? demoDeps({ lang: opts.lang ?? localeLang(Intl.DateTimeFormat().resolvedOptions().locale), port, dev: opts.dev }) : null
  const deps: Deps = demo ?? realDepsFor(opts, port)
  const app = createApp(deps)

  // Statique du paquet (indépendant du cwd et du lecteur), hors /api ; repli SPA sur index.html.
  const webRoot = pkgPath('dist', 'web')
  app.get('*', async (c, next) => {
    if (c.req.path.startsWith('/api/')) return next()
    const hit = (await readStatic(webRoot, c.req.path)) ?? (await readStatic(webRoot, '/index.html'))
    if (!hit) return next()
    return c.body(new Uint8Array(hit.body), 200, { 'content-type': hit.type })
  })

  // Compte GitHub détecté une fois au démarrage, gardé en mémoire (le fichier n'est écrit que par POST /api/config).
  if (!deps.config.owner) deps.config.owner = await detectOwner(deps.run)

  await new Promise<void>((resolve, reject) => {
    const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, () => {
      log(`HoloHQ${demo ? ' demo' : ''} listening on http://localhost:${port}`)
      if (demo) logMissesOnExit(demo.run)
      void preloadAll(deps, log)
      void startToolsDetection(deps)
      resolve()
    })
    server.on('error', (err: NodeJS.ErrnoException) => {
      reject(
        err.code === 'EADDRINUSE'
          ? new Error(`Port ${port} is already in use. Try: holohq --port <other port>`)
          : new Error(`Server error: ${err.message}`),
      )
    })
  })
}

const realDeps: StartDeps = { probe: probeHoloHQ, openUrl: (u) => openBrowser(u, log), listen, log }

export async function startServer(opts: StartOptions, deps: StartDeps = realDeps): Promise<StartResult> {
  if (opts.demo) logToFile = false
  // Priorité : --port > démo (4243, jamais le port de dev/test de HOLOHQ_PORT) > HOLOHQ_PORT > port de la config.
  let port = opts.port ?? (opts.demo ? DEMO_PORT : portFromEnv(process.env))
  if (port === null) {
    port =
      loadConfig(configPath(process.env, process.platform, homedir()), {
          dev: opts.dev,
          home: homedir(),
          exists: existsSync,
          locale: Intl.DateTimeFormat().resolvedOptions().locale,
        }).config.port
  }
  const url = `http://localhost:${port}/`
  const state = await deps.probe(port)
  if (state === 'other') {
    throw new Error(`Port ${port} is in use by another program. Try: holohq --port <other port>`)
  }
  if (state === 'holohq' || state === 'holohq-demo') {
    // Jamais réutiliser l'autre mode : on ouvrirait la démo en croyant voir ses vrais projets, ou l'inverse.
    const runningDemo = state === 'holohq-demo'
    if (runningDemo !== opts.demo) {
      const what = runningDemo ? 'the HoloHQ demo' : 'HoloHQ (not in demo mode)'
      throw new Error(`Port ${port} is used by ${what}. Try: holohq${opts.demo ? ' --demo' : ''} --port <other port>`)
    }
    deps.log(`HoloHQ${runningDemo ? ' demo' : ''} is already running on ${url}`)
    if (opts.open) deps.openUrl(url)
    return { port, url, reused: true }
  }
  await deps.listen(opts, port)
  if (opts.open) deps.openUrl(url)
  return { port, url, reused: false }
}

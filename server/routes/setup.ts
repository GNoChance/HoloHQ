import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import type { Hono } from 'hono'
import { errorBody } from '../../shared/errors.js'
import type { Deps } from '../app.js'
import { clearCaches } from '../cache.js'
import { saveConfig, storedPort, validateConfigInput, type StoredConfig } from '../config.js'
import type { ConfigInfo, ToolsInfo } from '../../shared/types.js'
import { detectOwner, detectTools, suggestRoots } from '../setup/tools.js'
import { forgetKnown } from './projects.js'

const TOOLS_TTL_MS = 30_000

// Détecteur d'outils de chaque app, pour lancer la détection au démarrage du serveur.
const detectors = new WeakMap<Deps, () => Promise<ToolsInfo>>()

/** Lance la détection des outils (au démarrage) : le premier chargement a déjà `tools`. Ne rejette jamais. */
export async function startToolsDetection(deps: Deps): Promise<void> {
  await detectors.get(deps)?.().catch(() => {})
}

export function register(app: Hono, deps: Deps): void {
  // Dernière détection des outils (gh auth status passe par le réseau) et celle en cours.
  let last: { at: number; value: ToolsInfo } | null = null
  let pending: Promise<ToolsInfo> | null = null
  const detect = (force = false): Promise<ToolsInfo> => {
    if (force || !pending) {
      const p: Promise<ToolsInfo> = detectTools(deps.run).then((value) => {
        // Une détection plus ancienne, finie après une plus récente, ne l'écrase pas.
        if (pending === p) last = { at: deps.now().getTime(), value }
        return value
      })
      pending = p
      const clear = () => {
        if (pending === p) pending = null
      }
      p.then(clear, clear)
    }
    return pending!
  }
  detectors.set(deps, () => detect())
  const recent = (): ToolsInfo | null => (last && deps.now().getTime() - last.at < TOOLS_TTL_MS ? last.value : null)

  /**
   * Premier lancement (écran Bienvenue) ou ?refresh=1 : on attend la détection. Sinon on répond tout de suite
   * avec la dernière valeur (null si jamais calculée : l'interface ne désactive rien) et on la rafraîchit en arrière-plan.
   */
  async function tools(refresh: boolean): Promise<ToolsInfo | null> {
    if (refresh) return detect(true)
    if (deps.setup.firstRun) return recent() ?? detect()
    if (!recent()) detect().catch(() => {})
    return last?.value ?? null
  }

  app.get('/api/config', async (c) => {
    const cfg = deps.config
    const refresh = c.req.query('refresh') === '1'
    const [t, owner] = await Promise.all([tools(refresh), cfg.owner ?? detectOwner(deps.run)])
    // Un compte détecté est gardé en mémoire (sans écrire le fichier) : plus de nouvel appel à gh ensuite.
    if (!cfg.owner && owner) cfg.owner = owner
    return c.json({
      firstRun: deps.setup.firstRun,
      configError: deps.setup.configError,
      platform: process.platform,
      owner,
      projectsRoot: cfg.projectsRoot,
      roots: cfg.roots,
      exclude: cfg.exclude,
      language: cfg.language,
      labelSet: cfg.labelSet,
      editorCommand: cfg.editorCommand,
      terminal: cfg.terminal,
      skills: cfg.skills,
      appearance: cfg.appearance,
      tools: t,
      // Démo : rien de la machine de l'utilisateur (ses dossiers) n'apparaît.
      suggestedRoots: deps.demo ? [] : suggestRoots(homedir(), existsSync),
      demo: deps.demo === true,
    } satisfies ConfigInfo)
  })

  app.post('/api/config', async (c) => {
    let body: unknown
    try {
      body = await c.req.json()
    } catch {
      return c.json(errorBody('invalidJson'), 400)
    }
    const v = validateConfigInput(body)
    if (!v.ok) return c.json(errorBody(v.code, v.vars), 400)
    // Au premier lancement, les labels suivent la langue choisie (sauf choix explicite).
    if (deps.setup.firstRun && v.value.labelSet === undefined) v.value.labelSet = v.value.language
    const { allowedOrigins, ...stored } = deps.config
    // Le port ne change pas à chaud ; le compte détecté est enregistré avec le reste.
    const next: StoredConfig = {
      ...stored,
      ...v.value,
      port: storedPort(deps.setup.file), // jamais l'override HOLOHQ_PORT
      owner: v.value.owner ?? stored.owner ?? (await detectOwner(deps.run)),
      skills: { ...stored.skills, ...(v.value.skills ?? {}) },
    }
    try {
      await saveConfig(deps.setup.file, next, deps.setup.configError !== null)
    } catch (e) {
      return c.json(errorBody('configWriteFailed', { detail: e instanceof Error ? e.message : String(e) }), 500)
    }
    Object.assign(deps.config, next, { port: deps.config.port })
    deps.setup.firstRun = false
    deps.setup.configError = null
    clearCaches()
    forgetKnown() // un projet d'un dossier retiré ne doit plus se résoudre
    return c.json(next)
  })
}

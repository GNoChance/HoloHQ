import { Hono, type MiddlewareHandler } from 'hono'
import { errorBody } from '../shared/errors.js'
import type { ConversationsResult, HoloConfig } from '../shared/types.js'
import type { FloorRead } from './claude/floor.js'
import type { Run } from './exec.js'
import type { LaunchCtx } from './launch.js'
import { clearCaches } from './cache.js'
import { guard } from './guard.js'
import type { scanLocalProjects } from './projects/scan.js'
import type { listSkills } from './skills.js'
import type { AutostartResult } from './autostartRun.js'
import { register as registerActions } from './routes/actions.js'
import { register as registerAutostart } from './routes/autostart.js'
import { register as registerConversations } from './routes/conversations.js'
import { register as registerFloor } from './routes/floor.js'
import { register as registerDetail } from './routes/detail.js'
import { register as registerLaunch } from './routes/launch.js'
import { register as registerHome } from './routes/home.js'
import { register as registerProjects } from './routes/projects.js'
import { register as registerRemotes } from './routes/remotes.js'
import { register as registerSetup } from './routes/setup.js'
import { register as registerWrite } from './routes/write.js'

export interface Deps {
  config: HoloConfig
  setup: { file: string; firstRun: boolean; configError: string | null }
  run: Run
  now: () => Date
  spawnDetached: (cmd: string, args: string[], cwd?: string) => void
  /** Machine sur laquelle lancer terminal et éditeur ; la vraie par défaut (les tests la simulent). */
  launchHost?: Omit<LaunchCtx, 'terminal'>
  /** Active ou retire le démarrage automatique ; branché en production (server/index.ts), simulé dans les tests ; absent, la route refuse. */
  runAutostart?: (mode: 'on' | 'off') => Promise<AutostartResult>
  /** Mode démo : données fictives, toute écriture refusée (403 `demoMode`). */
  demo?: boolean
  /** Scanner des projets locaux ; le vrai par défaut, le fictif en démo. */
  scan?: typeof scanLocalProjects
  /** Skills d'un projet ; lus sur le disque par défaut, fictifs en démo. */
  listSkills?: typeof listSkills
  /** Conversations Claude Code d'un projet ; le lecteur du disque en production, fictif en démo ; absent, liste vide. */
  conversations?: (projectPath: string) => Promise<ConversationsResult>
  /** Agents Claude Code de l'étage (sessions et sous-agents) ; le lecteur du disque en production, fictif en démo ; absent, étage vide. */
  floor?: () => Promise<FloorRead>
}

/** Démo : seules les lectures (GET, HEAD) et /api/refresh (vidage du cache) passent. */
const blockWrites: MiddlewareHandler = async (c, next) => {
  const read = c.req.method === 'GET' || c.req.method === 'HEAD'
  if (!read && c.req.path !== '/api/refresh') return c.json(errorBody('demoMode'), 403)
  await next()
}

export function createApp(deps: Deps): Hono {
  const app = new Hono()
  app.use('*', guard(deps.config))
  if (deps.demo) app.use('*', blockWrites)
  // `app` et `demo` : la sonde du démarrage reconnaît une instance HoloHQ et son mode.
  app.get('/api/health', (c) => c.json({ ok: true, app: 'holohq', demo: deps.demo === true }))
  app.post('/api/refresh', (c) => {
    clearCaches()
    return c.json({ ok: true })
  })
  registerSetup(app, deps)
  registerAutostart(app, deps)
  registerProjects(app, deps)
  registerDetail(app, deps)
  registerRemotes(app, deps)
  registerHome(app, deps)
  registerConversations(app, deps)
  registerFloor(app, deps)
  registerLaunch(app, deps)
  registerWrite(app, deps)
  registerActions(app, deps)
  return app
}

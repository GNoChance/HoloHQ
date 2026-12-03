/** Assemble les dépendances du serveur en mode démo : config en mémoire, faux run, faux scanner, écritures bloquées. */
import type { Lang } from '../../shared/types.js'
import type { Deps } from '../app.js'
import { demoConfig, DEMO_PORT } from './config.js'
import { DEMO_PROJECTS, daysAgoIso, demoPath } from './data.js'
import { demoFloor } from './floor.js'
import { demoRun, type DemoRun } from './run.js'
import { demoScan, demoSkills } from './scan.js'

/** Repère affiché à la place du chemin du fichier de config : la démo n'en a pas. */
export const DEMO_CONFIG_FILE = '(demo: in-memory config)'

export function demoDeps(opts: { lang: Lang; port?: number; dev?: boolean; now?: () => Date }): Deps & { run: DemoRun } {
  const now = opts.now ?? (() => new Date())
  const config = demoConfig(opts.lang, opts.port ?? DEMO_PORT)
  if (opts.dev) config.allowedOrigins.push('http://localhost:5173')
  return {
    demo: true,
    config,
    setup: { file: DEMO_CONFIG_FILE, firstRun: false, configError: null },
    run: demoRun(now),
    now,
    scan: demoScan,
    listSkills: demoSkills,
    conversations: async (path) => ({
      readable: true,
      items: (DEMO_PROJECTS.find((p) => demoPath(p.name) === path)?.conversations ?? []).map((c) => ({
        id: c.id,
        title: c.title,
        updatedAt: daysAgoIso(now(), c.daysAgo),
        branch: c.branch,
        lastPrompt: c.lastPrompt,
        active: false,
      })),
    }),
    floor: async () => ({ readable: true, agents: demoFloor(now()) }),
    // Jamais atteint : toute écriture (lancement, éditeur, nouveau projet) est refusée avant (middleware demoMode).
    spawnDetached: () => {},
  }
}

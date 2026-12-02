import { cached } from './cache.js'
import type { Deps } from './app.js'
import { listRemoteRepos } from './github/repos.js'
import { fetchProjectDetail } from './github/project.js'
import { scanProjects } from './projects/scan.js'

/** Réchauffe le cache GitHub au démarrage ; les erreurs sont seulement loguées. */
export async function preloadAll(deps: Deps, log: (msg: string) => void = () => {}): Promise<void> {
  try {
    const owner = deps.config.owner
    // Sans compte détecté : pas de liste de dépôts, seuls les détails des projets locaux sont préchargés.
    if (owner) await cached(`remotes:${owner}`, 60_000, deps.now, () => listRemoteRepos(deps.run, owner))
    const projects = (await scanProjects(deps)).filter((p) => p.repo)
    const queue = [...projects]
    const worker = async (): Promise<void> => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const repo = p.repo!
        try {
          await cached(`detail:${repo.owner}/${repo.name}`.toLowerCase(), 60_000, deps.now, () => fetchProjectDetail(deps.run, repo))
        } catch (e) {
          log(`Preload failed (${repo.name}): ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker))
  } catch (e) {
    log(`Preload failed: ${e instanceof Error ? e.message : String(e)}`)
  }
}

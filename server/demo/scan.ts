/** Scanner fictif du mode démo : les projets et leurs dossiers de skills viennent du jeu de données, jamais du disque. */
import type { LocalProject, HoloConfig, SkillInfo } from '../../shared/types.js'
import { projectId } from '../projects/scan.js'
import { DEMO_OWNER, DEMO_PROJECTS, demoPath } from './data.js'

export async function demoScan(): Promise<LocalProject[]> {
  return DEMO_PROJECTS.map((p) => {
    const path = demoPath(p.name)
    return { id: projectId(path), name: p.name, path, repo: p.github ? { owner: DEMO_OWNER, name: p.name } : null, duplicates: [] }
  })
}

/**
 * Remplace `listSkills` : les skills fictifs du projet, puis ceux de la config (skills de plugin, sans fichier à lire).
 * Un skill de config sans « : » (dossier global) n'est pas lu : la démo ne touche pas au disque.
 */
export async function demoSkills(projectPath: string, cfg: HoloConfig): Promise<SkillInfo[]> {
  const own = DEMO_PROJECTS.find((p) => demoPath(p.name) === projectPath)?.skills ?? []
  const out: SkillInfo[] = own.map((s) => ({ ...s, scope: 'projet' }))
  for (const name of Object.values(cfg.skills)) {
    if (name.includes(':') && !out.some((s) => s.name === name)) out.push({ name, description: '', scope: 'plugin' })
  }
  return out
}

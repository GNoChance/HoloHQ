import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { HoloConfig, SkillInfo } from '../shared/types.js'

/** Nom de skill : `reprise`, ou `plugin:skill` (un seul « : »). Source unique, partagée par la config et le lancement. */
export const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*(?::[A-Za-z0-9][A-Za-z0-9._-]*)?$/

function unquote(v: string): string {
  const t = v.trim()
  if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) return t.slice(1, -1)
  return t
}

/** Lit `name` et `description` du frontmatter YAML ; null si absent ou incomplet. */
export function parseFrontmatter(text: string): { name: string; description: string } | null {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (!m) return null
  const fields: Record<string, string> = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^(name|description):\s*(.*)$/.exec(line)
    if (kv) fields[kv[1]] = unquote(kv[2])
  }
  if (!fields.name || !SKILL_NAME.test(fields.name)) return null
  return { name: fields.name, description: fields.description ?? '' }
}

async function readSkill(file: string, dirName: string, scope: SkillInfo['scope']): Promise<SkillInfo | null> {
  try {
    const fm = parseFrontmatter(await readFile(file, 'utf8'))
    return fm && fm.name === dirName ? { ...fm, scope } : null
  } catch {
    return null
  }
}

export async function listSkills(projectPath: string, cfg: HoloConfig): Promise<SkillInfo[]> {
  const out: SkillInfo[] = []
  const seen = new Set<string>()
  const dir = join(projectPath, '.claude', 'skills')
  let names: string[] = []
  try {
    names = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort()
  } catch {
    // pas de dossier de skills dans ce projet
  }
  for (const n of names) {
    const s = await readSkill(join(dir, n, 'SKILL.md'), n, 'projet')
    if (s && !seen.has(s.name)) {
      seen.add(s.name)
      out.push(s)
    }
  }
  for (const n of Object.values(cfg.skills)) {
    if (n.includes(':')) {
      // Skill de plugin : pas de fichier à lire, on prend le nom configuré tel quel.
      if (!seen.has(n)) {
        seen.add(n)
        out.push({ name: n, description: '', scope: 'plugin' })
      }
      continue
    }
    const s = await readSkill(join(cfg.globalSkillsDir, n, 'SKILL.md'), n, 'global')
    if (s && !seen.has(s.name)) {
      seen.add(s.name)
      out.push(s)
    }
  }
  return out
}

import { createHash } from 'node:crypto'
import { readdir, stat } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import type { LocalProject } from '../../shared/types.js'
import type { Deps } from '../app.js'
import type { Run } from '../exec.js'
import { parseGithubRemote } from './remote.js'

const norm = (p: string): string => resolve(p).toLowerCase()

export function projectId(path: string): string {
  return createHash('sha1').update(norm(path)).digest('hex').slice(0, 10)
}

async function mtime(p: string): Promise<number> {
  try {
    return (await stat(p)).mtimeMs
  } catch {
    return 0
  }
}

async function hasGit(dir: string): Promise<boolean> {
  try {
    await stat(join(dir, '.git'))
    return true
  } catch {
    return false
  }
}

async function recency(dir: string): Promise<number> {
  const g = join(dir, '.git')
  return Math.max(await mtime(g), await mtime(join(g, 'HEAD')), await mtime(join(g, 'index')))
}

interface Candidate { path: string; mtime: number; repo: LocalProject['repo'] }

export async function scanLocalProjects(roots: string[], exclude: string[], run: Run): Promise<LocalProject[]> {
  const excluded = new Set(exclude.map(norm))
  const excludedNames = new Set(exclude.map((e) => e.toLowerCase()))
  const seen = new Set<string>()
  const dirs: string[] = []
  for (const root of roots) {
    let entries
    try {
      entries = await readdir(root, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue
      const p = join(root, e.name)
      const key = norm(p)
      if (seen.has(key) || excluded.has(key) || excludedNames.has(e.name.toLowerCase())) continue
      seen.add(key)
      if (await hasGit(p)) dirs.push(p)
    }
  }

  const cands: Candidate[] = await Promise.all(
    dirs.map(async (path) => {
      const r = await run('git', ['-C', path, 'remote', 'get-url', 'origin'])
      return { path, mtime: await recency(path), repo: r.code === 0 ? parseGithubRemote(r.stdout) : null }
    }),
  )

  const groups = new Map<string, Candidate[]>()
  for (const c of cands) {
    const key = c.repo ? `repo:${c.repo.owner}/${c.repo.name}`.toLowerCase() : `path:${norm(c.path)}`
    groups.set(key, [...(groups.get(key) ?? []), c])
  }
  return [...groups.values()].map((g) => {
    const sorted = [...g].sort((a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path))
    const [best, ...rest] = sorted
    return {
      id: projectId(best.path),
      name: best.repo ? best.repo.name : basename(best.path),
      path: best.path,
      repo: best.repo,
      duplicates: rest.map((c) => c.path),
    }
  })
}

/** Projets locaux par le scanner des dépendances : le fictif en démo, le vrai sinon. */
export function scanProjects(deps: Pick<Deps, 'config' | 'run' | 'scan'>): Promise<LocalProject[]> {
  return (deps.scan ?? scanLocalProjects)(deps.config.roots, deps.config.exclude, deps.run)
}

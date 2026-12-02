import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pkgPath } from '../paths.js'
import type { Lang, RepoRef } from '../../shared/types.js'
import type { Run } from '../exec.js'
import { GhError } from '../github/gh.js'
import { Conflict, exists } from './clone.js'
import { createRemote } from './publish.js'

export { suggestRepoName } from './publish.js'

const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/

export function isValidNewProjectName(n: string): boolean {
  return typeof n === 'string' && NAME.test(n)
}

async function git(run: Run, cwd: string, args: string[]): Promise<void> {
  const r = await run('git', args, { cwd })
  if (r.code !== 0) throw new GhError(r.stderr.trim() || `git ${args[0]} failed`, r.code)
}

async function render(lang: Lang, file: string, vars: Record<string, string>): Promise<string> {
  let t = await readFile(pkgPath('templates', lang, file), 'utf8')
  for (const [k, v] of Object.entries(vars)) t = t.split(`{{${k}}}`).join(v)
  return t
}

/** Crée dossier + git + dépôt GitHub + convention. Retourne le chemin et le dépôt. */
export async function createNewProject(run: Run, owner: string, root: string, name: string, isPublic: boolean, labelSet: Lang, now: Date, opts: { lang: Lang; kickoff: string }): Promise<{ path: string; repo: RepoRef }> {
  const path = join(root, name)
  if (await exists(path)) throw new Conflict(`Folder ${path} already exists`, 'folderExists', { path })
  const view = await run('gh', ['repo', 'view', `${owner}/${name}`, '--json', 'name'])
  if (view.code === 0) throw new Conflict(`Repository ${owner}/${name} already exists`, 'repoExists', { repo: `${owner}/${name}` })
  const vars = { name, date: now.toISOString().slice(0, 10), kickoff: opts.kickoff }
  await mkdir(path, { recursive: true })
  await writeFile(join(path, 'CLAUDE.md'), await render(opts.lang, 'CLAUDE.md', vars), 'utf8')
  await writeFile(join(path, 'README.md'), await render(opts.lang, 'README.md', vars), 'utf8')
  await git(run, path, ['init', '-b', 'main'])
  await git(run, path, ['add', '.'])
  await git(run, path, ['commit', '-m', opts.lang === 'fr' ? 'chore: démarrage du projet' : 'chore: initial commit'])
  const repo = await createRemote(run, owner, name, path, isPublic, labelSet)
  return { path, repo }
}

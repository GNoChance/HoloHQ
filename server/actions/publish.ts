import { LABEL_SETS } from '../../shared/labels.js'
import type { Lang, RepoRef } from '../../shared/types.js'
import type { Run } from '../exec.js'
import { GhError } from '../github/gh.js'
import { ensureConvention } from '../github/write.js'
import { Conflict, REPO_NAME } from './clone.js'

export { suggestRepoName } from '../../shared/repoName.js'

/** gh repo create ... --push puis convention (dépôt neuf : jeu de labels de la config). Conflict si un origin existe. */
export async function createRemote(run: Run, owner: string, repoName: string, path: string, isPublic: boolean, labelSet: Lang): Promise<RepoRef> {
  if (!REPO_NAME.test(repoName)) throw new RangeError('Invalid repository name')
  const repo = { owner, name: repoName }
  const r = await run('gh', ['repo', 'create', `${owner}/${repoName}`, isPublic ? '--public' : '--private', '--source', path, '--remote', 'origin', '--push'])
  if (r.code !== 0) throw new GhError(r.stderr.trim() || 'gh repo create failed', r.code)
  await ensureConvention(run, repo, LABEL_SETS[labelSet])
  return repo
}

export async function publishProject(run: Run, owner: string, path: string, repoName: string, isPublic: boolean, labelSet: Lang): Promise<RepoRef> {
  const o = await run('git', ['-C', path, 'remote', 'get-url', 'origin'])
  if (o.code === 0) throw new Conflict('This project already has an origin remote', 'originExists')
  return createRemote(run, owner, repoName, path, isPublic, labelSet)
}

import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Run } from '../exec.js'
import type { ErrorCode, ErrorVars } from '../../shared/errors.js'
import { GhError } from '../github/gh.js'

import { REPO_NAME } from '../../shared/repoName.js'

export { REPO_NAME }

export async function exists(p: string): Promise<boolean> {
  try {
    await stat(p)
    return true
  } catch {
    return false
  }
}

/** Conflit (409) : le code précise lequel (dossier, dépôt, remote déjà présents). */
export class Conflict extends Error {
  constructor(
    message: string,
    readonly code: ErrorCode = 'conflict',
    readonly vars?: ErrorVars,
  ) {
    super(message)
  }
}

/** Clone owner/name dans root/name ; Conflict si le dossier existe. */
export async function cloneRepo(run: Run, owner: string, name: string, root: string): Promise<string> {
  if (!REPO_NAME.test(name)) throw new RangeError('Invalid repository name')
  const target = join(root, name)
  if (await exists(target)) throw new Conflict(`Folder ${target} already exists`, 'folderExists', { path: target })
  const r = await run('gh', ['repo', 'clone', `${owner}/${name}`, target])
  if (r.code !== 0) throw new GhError(r.stderr.trim() || 'gh repo clone failed', r.code)
  return target
}

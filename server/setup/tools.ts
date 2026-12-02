import { posix, win32 } from 'node:path'
import type { ToolsInfo } from '../../shared/types.js'
import type { Run } from '../exec.js'

/** Code 0 = vrai ; une exception (exécutable introuvable) compte comme faux. */
async function works(run: Run, cmd: string, args: string[]): Promise<boolean> {
  try {
    return (await run(cmd, args)).code === 0
  } catch {
    return false
  }
}

export async function detectTools(run: Run, platform: NodeJS.Platform = process.platform): Promise<ToolsInfo> {
  // Sous Windows, npm installe claude.cmd : execFile ne le trouve pas, `where` oui.
  const claudeCheck = platform === 'win32' ? works(run, 'where', ['claude']) : works(run, 'claude', ['--version'])
  const [git, gh, ghAuth, claude] = await Promise.all([
    works(run, 'git', ['--version']),
    works(run, 'gh', ['--version']),
    works(run, 'gh', ['auth', 'status']),
    claudeCheck,
  ])
  return { git, gh, ghAuth, claude }
}

/** Compte GitHub connecté à `gh`, ou null (lecture seule). */
export async function detectOwner(run: Run): Promise<string | null> {
  try {
    const r = await run('gh', ['api', 'user', '-q', '.login'])
    const login = r.stdout.trim()
    return r.code === 0 && login ? login : null
  } catch {
    return null
  }
}

/** Dossiers de projets usuels qui existent sur cette machine. */
export function suggestRoots(home: string, exists: (p: string) => boolean): string[] {
  const p = home.includes('\\') ? win32 : posix
  return ['Projects', 'projects', 'code', 'dev', 'src'].map((n) => p.join(home, n)).filter((d) => exists(d))
}

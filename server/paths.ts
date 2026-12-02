import { existsSync } from 'node:fs'
import { dirname, join, posix, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Racine du paquet : remonte depuis ce fichier jusqu'au package.json (tsx ou dist/server/server). */
export function pkgRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (;;) {
    if (existsSync(join(dir, 'package.json'))) return dir
    const parent = dirname(dir)
    if (parent === dir) throw new Error('package.json not found')
    dir = parent
  }
}

export function pkgPath(...parts: string[]): string {
  return join(pkgRoot(), ...parts)
}

/** Dossier des journaux du serveur, selon l'OS. */
export function dataDir(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): string {
  if (platform === 'win32') return win32.join(env.LOCALAPPDATA || win32.join(home, 'AppData', 'Local'), 'holohq')
  if (platform === 'darwin') return posix.join(home, 'Library', 'Logs', 'holohq')
  return posix.join(env.XDG_STATE_HOME || posix.join(home, '.local', 'state'), 'holohq')
}

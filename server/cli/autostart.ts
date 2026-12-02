import { pathToFileURL } from 'node:url'
import { realAutostartDeps, runAutostart } from '../autostartRun.js'
import type { CliIo } from './io.js'

export async function autostartCommand(args: string[], io: Pick<CliIo, 'out' | 'err'>): Promise<number> {
  const mode = args[0]
  if (mode !== 'on' && mode !== 'off') {
    io.err('Usage: holohq autostart on|off')
    return 1
  }
  const r = await runAutostart(mode, await realAutostartDeps())
  for (const s of r.steps) io.out(s)
  if (!r.ok) {
    io.err(r.detail)
    return 1
  }
  return 0
}

// Enveloppe `npm run autostart` (exécution directe uniquement).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await autostartCommand(process.argv.slice(2), { out: console.log, err: console.error }))
}

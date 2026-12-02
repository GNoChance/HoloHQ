import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { configPath, defaultConfig, saveConfig, storedPort, validateConfigInput, type StoredConfig } from '../config.js'
import type { CliIo } from './io.js'

const USAGE = 'Usage: holohq config path | import <file.json>'

export async function configCommand(args: string[], io: Pick<CliIo, 'out' | 'err'>): Promise<number> {
  const [mode, input] = args
  const file = configPath(process.env, process.platform, homedir())
  if (mode === 'path') {
    io.out(file)
    return 0
  }
  if (mode === 'import' && input) {
    let body: unknown
    try {
      body = JSON.parse(readFileSync(input, 'utf8'))
    } catch (e) {
      io.err(`${input}: ${e instanceof Error ? e.message : String(e)}`)
      return 1
    }
    const checked = validateConfigInput(body)
    if (!checked.ok) {
      io.err(`${input}: ${checked.error}`)
      return 1
    }
    const defaults = defaultConfig(homedir(), existsSync, Intl.DateTimeFormat().resolvedOptions().locale)
    const cfg: StoredConfig = {
      ...defaults,
      ...checked.value,
      port: storedPort(file),
      skills: { ...defaults.skills, ...(checked.value.skills ?? {}) },
    }
    // L'ancien fichier, s'il existe, est conservé en .bak.
    await saveConfig(file, cfg, true)
    io.out(`Config imported to ${file}`)
    return 0
  }
  io.err(USAGE)
  return 1
}

// Enveloppe `npm run config` (exécution directe uniquement).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await configCommand(process.argv.slice(2), { out: console.log, err: console.error }))
}

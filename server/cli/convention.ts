import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { configPath, loadConfig } from '../config.js'
import { run } from '../exec.js'
import { repoLabelSet } from '../github/labels.js'
import { ensureConvention } from '../github/write.js'
import type { CliIo } from './io.js'

const USAGE = 'Usage: holohq convention <owner>/<repo> [--lang en|fr]'

export async function conventionCommand(args: string[], io: Pick<CliIo, 'out' | 'err'>): Promise<number> {
  let lang: 'en' | 'fr' | null = null
  const rest: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--lang') {
      const v = args[++i]
      if (v !== 'en' && v !== 'fr') {
        io.err(USAGE)
        return 1
      }
      lang = v
    } else rest.push(args[i])
  }
  const arg = rest[0] ?? ''
  const m = rest.length === 1 ? arg.match(/^([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9._-]+)$/) : null
  if (!m) {
    io.err(USAGE)
    return 1
  }
  try {
    const repo = { owner: m[1], name: m[2] }
    const fallback = lang ?? loadConfig(configPath(process.env, process.platform, homedir()), {
      home: homedir(),
      exists: existsSync,
      locale: Intl.DateTimeFormat().resolvedOptions().locale,
    }).config.labelSet
    // Le jeu déjà présent dans le dépôt prime (jamais de second jeu) ; --lang ou la config ne servent que de repli.
    const set = await repoLabelSet(run, repo, fallback)
    const r = await ensureConvention(run, repo, set)
    io.out(`Convention in place on ${arg} (labels ${set.lang})${r.journalCreated ? ' (journal created and pinned)' : ' (journal already present)'}.`)
    return 0
  } catch (e) {
    io.err(e instanceof Error ? e.message : String(e))
    return 1
  }
}

// Enveloppe `npm run convention` (exécution directe uniquement).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await conventionCommand(process.argv.slice(2), { out: console.log, err: console.error }))
}

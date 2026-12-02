import { readFileSync } from 'node:fs'
import { pkgPath } from '../paths.js'
import { startServer, type StartOptions } from '../start.js'
import { autostartCommand } from './autostart.js'
import { configCommand } from './config.js'
import { conventionCommand } from './convention.js'
import type { CliIo as BaseIo } from './io.js'

export type Command =
  | { kind: 'start'; demo: boolean; open: boolean; port: number | null; lang: 'en' | 'fr' | null }
  | { kind: 'version' }
  | { kind: 'help' }
  | { kind: 'autostart'; mode: 'on' | 'off' }
  | { kind: 'convention'; args: string[] }
  | { kind: 'config'; args: string[] }
  | { kind: 'error'; message: string }

export type CliIo = BaseIo & {
  start(opts: StartOptions): Promise<unknown>
  version(): string
  autostart(args: string[]): Promise<number>
  convention(args: string[]): Promise<number>
  config(args: string[]): Promise<number>
}

export const HELP = `HoloHQ - a holographic HUD cockpit for your GitHub projects.

Usage:
  holohq [start] [--demo] [--no-open] [--port <n>] [--lang en|fr]
  holohq autostart on|off
  holohq convention <owner>/<repo> [--lang en|fr]
  holohq config path | import <file.json>
  holohq --version | -v
  holohq --help | -h

Commands:
  start         Start HoloHQ and open it in your browser (default)
  autostart     Start HoloHQ automatically at login (on) or stop doing so (off)
  convention    Set up the label convention and journal issue on a repository
  config        Print the config file path, or import a config file

Options:
  --demo        Run on built-in sample data (default port 4243, nothing is read or written)
  --no-open     Do not open the browser
  --port <n>    Listen on this port (default: the configured port)
  --lang en|fr  Language of the demo data
  --version     Print the version
  --help        Print this help
`

export function parseArgs(argv: string[]): Command {
  const [first, ...tail] = argv
  switch (first) {
    case '--version':
    case '-v':
      return { kind: 'version' }
    case '--help':
    case '-h':
      return { kind: 'help' }
    case 'autostart':
      return tail.length === 1 && (tail[0] === 'on' || tail[0] === 'off')
        ? { kind: 'autostart', mode: tail[0] }
        : { kind: 'error', message: 'Usage: holohq autostart on|off' }
    case 'convention':
      return { kind: 'convention', args: tail }
    case 'config':
      return { kind: 'config', args: tail }
  }
  const rest = first === 'start' ? tail : argv
  const cmd = { kind: 'start' as const, demo: false, open: true, port: null as number | null, lang: null as 'en' | 'fr' | null }
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (a === '--demo') cmd.demo = true
    else if (a === '--no-open') cmd.open = false
    else if (a === '--port') {
      const v = rest[++i]
      const n = Number(v)
      if (v === undefined || !/^\d+$/.test(v) || n < 1 || n > 65535) {
        return { kind: 'error', message: `Invalid port: ${v ?? '(missing)'}. Expected a number from 1 to 65535.` }
      }
      cmd.port = n
    } else if (a === '--lang') {
      const v = rest[++i]
      if (v !== 'en' && v !== 'fr') return { kind: 'error', message: `Invalid language: ${v ?? '(missing)'}. Expected en or fr.` }
      cmd.lang = v
    } else if (a === '--version' || a === '-v') return { kind: 'version' }
    else if (a === '--help' || a === '-h') return { kind: 'help' }
    else return { kind: 'error', message: `Unknown command or option: ${a}` }
  }
  if (cmd.lang !== null && !cmd.demo) return { kind: 'error', message: '--lang only applies to --demo' }
  return cmd
}

export async function main(argv: string[], io: CliIo): Promise<number> {
  const cmd = parseArgs(argv)
  try {
    switch (cmd.kind) {
      case 'version':
        io.out(io.version())
        return 0
      case 'help':
        io.out(HELP)
        return 0
      case 'autostart':
        return await io.autostart([cmd.mode])
      case 'convention':
        return await io.convention(cmd.args)
      case 'config':
        return await io.config(cmd.args)
      case 'error':
        io.err(cmd.message)
        io.err('Run "holohq --help" for usage.') // erreurs d'usage seulement
        return 1
      case 'start':
        await io.start({ demo: cmd.demo, open: cmd.open, port: cmd.port, lang: cmd.lang, dev: false })
        return await new Promise<number>(() => {}) // le serveur tourne jusqu'à Ctrl+C
    }
  } catch (e) {
    io.err(e instanceof Error ? e.message : String(e))
    return 1
  }
}

export function realIo(): CliIo {
  const base = { out: (s: string) => console.log(s), err: (s: string) => console.error(s) }
  return {
    ...base,
    start: async (opts) => {
      const r = await startServer(opts)
      if (r.reused) {
        base.out(`HoloHQ is already running at ${r.url}`)
        process.exit(0)
      }
      base.out(`HoloHQ is running at ${r.url} (Ctrl+C to stop)`)
    },
    version: () => (JSON.parse(readFileSync(pkgPath('package.json'), 'utf8')) as { version: string }).version,
    autostart: (a) => autostartCommand(a, base),
    convention: (a) => conventionCommand(a, base),
    config: (a) => configCommand(a, base),
  }
}

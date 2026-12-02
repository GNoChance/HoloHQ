import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main, parseArgs, type CliIo } from '../server/cli/main'

const start = { kind: 'start', demo: false, open: true, port: null, lang: null }
const version = (JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string }).version

describe('parseArgs', () => {
  it('start par défaut', () => {
    expect(parseArgs([])).toEqual(start)
    expect(parseArgs(['start'])).toEqual(start)
  })
  it('options', () => {
    expect(parseArgs(['--demo'])).toMatchObject({ kind: 'start', demo: true })
    expect(parseArgs(['--no-open'])).toMatchObject({ open: false })
    expect(parseArgs(['--port', '5000'])).toMatchObject({ port: 5000 })
    expect(parseArgs(['--demo', '--lang', 'fr'])).toMatchObject({ demo: true, lang: 'fr' })
  })
  it('--lang sans --demo est une erreur', () => {
    expect(parseArgs(['--lang', 'fr'])).toEqual({ kind: 'error', message: '--lang only applies to --demo' })
    expect(parseArgs(['start', '--lang', 'en']).kind).toBe('error')
  })
  it('ports et langues invalides', () => {
    expect(parseArgs(['--port', 'abc']).kind).toBe('error')
    expect(parseArgs(['--port', '70000']).kind).toBe('error')
    expect(parseArgs(['--port']).kind).toBe('error')
    expect(parseArgs(['--lang', 'de']).kind).toBe('error')
  })
  it('version et aide', () => {
    expect(parseArgs(['--version']).kind).toBe('version')
    expect(parseArgs(['-v']).kind).toBe('version')
    expect(parseArgs(['--help']).kind).toBe('help')
  })
  it('sous-commandes', () => {
    expect(parseArgs(['autostart', 'on'])).toEqual({ kind: 'autostart', mode: 'on' })
    expect(parseArgs(['autostart', 'maybe']).kind).toBe('error')
    expect(parseArgs(['convention', 'a/b', '--lang', 'en'])).toEqual({ kind: 'convention', args: ['a/b', '--lang', 'en'] })
    expect(parseArgs(['config', 'path'])).toEqual({ kind: 'config', args: ['path'] })
    expect(parseArgs(['frobnicate']).kind).toBe('error')
  })
})

function fakeIo() {
  const out: string[] = []
  const err: string[] = []
  const io: CliIo = {
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    start: async () => {},
    version: () => version,
    autostart: async () => 0,
    convention: async () => 0,
    config: async () => 0,
  }
  return { io, out, err }
}

describe('main', () => {
  it('--version écrit la version et renvoie 0', async () => {
    const { io, out } = fakeIo()
    expect(await main(['--version'], io)).toBe(0)
    expect(out).toEqual([version])
  })
  it('--help liste les commandes', async () => {
    const { io, out } = fakeIo()
    expect(await main(['--help'], io)).toBe(0)
    expect(out.join('\n')).toContain('holohq autostart on|off')
  })
  it('une erreur écrit le message et renvoie 1', async () => {
    const { io, err } = fakeIo()
    expect(await main(['frobnicate'], io)).toBe(1)
    expect(err[0]).toContain('frobnicate')
    expect(err.join('\n')).toContain('Run "holohq --help"')
  })
  it('un échec de démarrage renvoie 1', async () => {
    const { io, err } = fakeIo()
    io.start = async () => {
      throw new Error('Port 1 busy --port')
    }
    expect(await main([], io)).toBe(1)
    expect(err[0]).toContain('Port 1 busy')
    expect(err.join(' ')).not.toContain('--help') // pas d'aide pour une erreur d'exécution
  })
})

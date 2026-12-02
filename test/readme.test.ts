import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const root = join(import.meta.dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
const files = ['README.md', 'README.fr.md']

describe('READMEs', () => {
  it.each(files)('%s: every referenced image exists', (f) => {
    const md = read(f)
    const refs = [...md.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)].map((m) => m[1]!).filter((r) => !/^https?:/.test(r))
    expect(refs.length).toBeGreaterThan(0)
    for (const r of refs) expect(existsSync(join(root, dirname(f), r)), r).toBe(true)
  })

  it.each(files)('%s: every relative link resolves', (f) => {
    const md = read(f)
    const refs = [...md.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)\)/g)].map((m) => m[1]!.split('#')[0]!).filter((r) => r && !/^(https?:|mailto:)/.test(r))
    expect(refs.length).toBeGreaterThan(0)
    for (const r of refs) expect(existsSync(join(root, dirname(f), r)), r).toBe(true)
  })

  it('README.md has the key install, demo and legal content', () => {
    const md = read('README.md')
    for (const s of [
      'npx holohq',
      'gh auth login',
      '/plugin marketplace add GNoChance/HoloHQ',
      '/plugin install holohq@holohq',
      'npx holohq --demo',
      'Not affiliated with Anthropic',
      'actions/workflows/ci.yml/badge.svg',
      'MIT',
      'HOLOHQ_CONFIG',
      'HOLOHQ_PORT',
    ]) {
      expect(md, s).toContain(s)
    }
  })

  it.each(files)('%s: no legacy references', (f) => {
    const md = read(f)
    for (const s of ['docs/captures', 'X-QG', 'npm run autostart:install']) expect(md).not.toContain(s)
  })

  it.each(files)('%s: global install hint, globalSkillsDir documented, no duplicated telemetry line', (f) => {
    const md = read(f)
    expect(md).toContain('npm i -g holohq')
    expect(md).toContain('globalSkillsDir')
    expect(md).not.toMatch(/\. (No telemetry|Aucune télémétrie)\./)
  })

  it('both READMEs cross-link and the plugin README links to the main one', () => {
    expect(read('README.md')).toContain('README.fr.md')
    expect(read('README.fr.md')).toContain('README.md')
    expect(read('plugin/README.md')).toContain('../README.md')
  })
})

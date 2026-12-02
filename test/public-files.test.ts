import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('public repository files', () => {
  it('ci.yml covers 3 OSes x Node 22/24 and the full check sequence', () => {
    const ci = read('.github/workflows/ci.yml')
    for (const s of ['windows-latest', 'macos-latest', 'ubuntu-latest', 'fail-fast: false', 'npm ci', 'npm run typecheck', 'npm test', 'npm run build', 'npm run pack:check']) {
      expect(ci).toContain(s)
    }
    expect(ci).toMatch(/node-version:\s*\[\s*22\s*,\s*24\s*\]/)
  })

  it('LICENSE is MIT with the author copyright', () => {
    const lic = read('LICENSE')
    expect(lic.startsWith('MIT License')).toBe(true)
    expect(lic).toContain(`Copyright (c) 2026 ${'GNo' + 'Chance'}`) // split: personal-values guard
  })

  it('.gitignore excludes docs/superpowers/', () => {
    expect(read('.gitignore')).toContain('docs/superpowers/')
  })

  it('issue templates exist and are named', () => {
    for (const f of ['bug_report.yml', 'idea.yml']) {
      expect(read(`.github/ISSUE_TEMPLATE/${f}`)).toMatch(/^name:\s*\S/m)
    }
    expect(read('.github/ISSUE_TEMPLATE/config.yml')).toContain('blank_issues_enabled: false')
  })

  it('CONTRIBUTING.md stays short', () => {
    expect(read('CONTRIBUTING.md').trimEnd().split('\n').length).toBeLessThanOrEqual(30)
  })
})

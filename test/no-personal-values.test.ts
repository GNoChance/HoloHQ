import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script, no type declarations
import { auditTree, buildRules, decodeFile, decodeTermsFile, ownerFromPackage } from '../scripts/audit-public.mjs'

// Single source of truth: the rules live in scripts/audit-public.mjs. This test holds no
// personal value. The owner comes from package.json (allowed only as `<owner>/HoloHQ`);
// author-specific terms come from an optional file kept outside the public repository
// (env HOLOHQ_AUDIT_TERMS, else docs/superpowers/audit-terms.txt). Without it that check is
// skipped (visibly); if HOLOHQ_AUDIT_TERMS is set but the file is missing, it fails.

type Finding = { path: string; line: number; term: string }
type File = { path: string; text: string | null; binary?: boolean }

const root = join(import.meta.dirname, '..')
const dirs = ['server', 'shared', 'web/src', 'templates', 'scripts', 'plugin', '.claude-plugin', 'test', '.github', 'docs']
const rootFiles = readdirSync(root).filter((n) => /^(README.*|package\.json|LICENSE|CONTRIBUTING\.md)$/.test(n))
const skip = new Set(['node_modules', 'dist'])
const skipPaths = new Set([join(root, 'docs', 'superpowers')]) // plan de travail, hors dépôt (gitignoré)

const envTerms = process.env.HOLOHQ_AUDIT_TERMS
const termsPath = envTerms || join(root, 'docs', 'superpowers', 'audit-terms.txt')
const hasTerms = Boolean(envTerms) || existsSync(termsPath)

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (skip.has(n)) continue
    const p = join(dir, n)
    if (skipPaths.has(p)) continue
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

function load(): File[] {
  const paths = rootFiles.map((n) => join(root, n))
  for (const d of dirs) {
    expect(existsSync(join(root, d)), `${d} doit exister`).toBe(true)
    walk(join(root, d), paths)
  }
  return paths.map((f) => decodeFile(relative(root, f).split('\\').join('/'), readFileSync(f)))
}

const audit = (terms: string[]): string[] => {
  const rules = buildRules(root, terms)
  return (auditTree(load(), rules.terms, rules.allowed, rules.opts) as Finding[]).map((f) => `${f.path}:${f.line}: ${f.term}`)
}

const WIN = 'C:' + '\\Users\\' // split: keep this file clean for the audit itself

describe('aucune valeur personnelle dans le code livré', () => {
  it('le propriétaire est dérivé de package.json (repository.url)', () => {
    expect(ownerFromPackage(root)).toEqual(expect.stringMatching(/\S/))
  })

  it('le périmètre livré (sources, tests, fichiers racine, .github) est propre : propriétaire, chemins, e-mails', () => {
    const files = load()
    expect(files.length).toBeGreaterThan(0)
    const paths = files.map((f) => f.path)
    for (const p of ['package.json', 'LICENSE', 'README.md', 'CONTRIBUTING.md']) expect(paths, p).toContain(p)
    expect(audit([])).toEqual([])
  })

  it.skipIf(!hasTerms)('aucun terme du fichier de termes (HOLOHQ_AUDIT_TERMS ou docs/superpowers/audit-terms.txt)', () => {
    expect(existsSync(termsPath), `fichier de termes introuvable : ${termsPath}`).toBe(true)
    const terms = decodeTermsFile(readFileSync(termsPath))
    expect(terms.length, 'le fichier de termes est vide').toBeGreaterThan(0)
    expect(audit(terms)).toEqual([])
  })

  describe('règles génériques, sur un dépôt fictif', () => {
    const d = mkdtempSync(join(tmpdir(), 'npv-'))
    writeFileSync(join(d, 'package.json'), JSON.stringify({ repository: { url: 'git+https://github.com/octocat/HoloHQ.git' } }))
    const { terms, allowed, opts } = buildRules(d, ['alice-secret'])
    rmSync(d, { recursive: true, force: true })
    const run = (text: string, path = 'a.txt') => (auditTree([{ path, text }], terms, allowed, opts) as Finding[]).length
    it('termes du fichier et propriétaire hors <propriétaire>/HoloHQ', () => {
      expect(run('x Alice-Secret')).toBe(1)
      expect(run('by octocat')).toBe(1)
      expect(run('octocat/HoloHQ-private')).toBe(1)
      expect(run('octocat/Other')).toBe(1)
      expect(run('/plugin marketplace add octocat/HoloHQ')).toBe(0)
      expect(run('Copyright octocat', 'LICENSE')).toBe(0)
      expect(run('Copyright octocat <octocat@gmail' + '.com>', 'LICENSE')).toBe(1)
    })
    it('chemins de profil réalistes signalés, profil fictif permis', () => {
      expect(run(`${WIN}bob\\p`)).toBe(1)
      expect(run('c:' + '/users/bob/p')).toBe(1)
      expect(run(`${WIN}bob\\p`.replaceAll('\\', '\\\\'))).toBe(1)
      expect(run('/' + 'Users/bob/p/')).toBe(1)
      expect(run('/' + 'home/bob/p/')).toBe(1)
      expect(run(`${WIN}ada\\p`)).toBe(0)
      expect(run('/home/ada/p /Users/ada/p')).toBe(0)
    })
    it('adresses e-mail réelles signalées', () => {
      expect(run('bob@corp' + '.io')).toBe(1)
      expect(run('123+bob@users.noreply.github.com')).toBe(0)
    })
  })
})

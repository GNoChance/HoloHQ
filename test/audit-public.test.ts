import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script, no type declarations
import { auditTree, decodeFile } from '../scripts/audit-public.mjs'

type Finding = { path: string; line: number; term: string }
type F = { path: string; text: string | null; binary?: boolean }
const audit = (files: F[], terms: string[] = [], allowed: RegExp[] = [], opts = {}): Finding[] => auditTree(files, terms, allowed, opts)
const one = (text: string, terms: string[] = [], path = 'a.txt') => audit([{ path, text }], terms)

// Fixture literals are split so that this file stays clean for the audit itself.
const WIN = 'C:' + '\\Users\\'
const U = '/' + 'Users/'
const H = '/' + 'home/'
const script = join(import.meta.dirname, '..', 'scripts', 'audit-public.mjs')

describe('auditTree', () => {
  it('finds a term case-insensitively with file and line', () => {
    const f = audit([{ path: 'a.md', text: 'ok\nsee Secret-Project here' }], ['secret-project'])
    expect(f).toEqual([{ path: 'a.md', line: 2, term: 'secret-project' }])
  })

  it('ignores accents and Unicode normalisation on both sides', () => {
    expect(one('Cafe Mystere', ['Café Mystère'])).toHaveLength(1)
    expect(one('Café Mystère', ['cafe mystere'])).toHaveLength(1)
    expect(one('Café Mystère', ['Café Mystère'])).toHaveLength(1) // NFD text
  })

  it('decodes unicode, hex and percent escapes before matching', () => {
    expect(one('"caf\\u00e9 myst\\u00e8re"', ['café mystère'])).toHaveLength(1)
    expect(one('alice\\x2dsecret', ['alice-secret'])).toHaveLength(1)
    expect(one('alice%2Dsecret', ['alice-secret'])).toHaveLength(1)
  })

  it('checks file names against terms too', () => {
    const f = audit([{ path: 'notes/alice-secret.txt', text: 'clean' }], ['alice-secret'])
    expect(f).toEqual([{ path: 'notes/alice-secret.txt', line: 0, term: 'alice-secret' }])
  })

  it('allows the owner only inside owner/repo, and in LICENSE', () => {
    const allowed = [/octocat\/HoloHQ(?:\.git)?(?![\w.-])/g]
    const opts = { licenseAllowed: [/octocat/gi] }
    const ok = audit([
      { path: 'README.md', text: 'npx octocat/HoloHQ and git+https://github.com/octocat/HoloHQ.git' },
      { path: 'LICENSE', text: 'Copyright (c) 2026 octocat' },
    ], ['octocat'], allowed, opts)
    expect(ok).toEqual([])
    const bad = audit([
      { path: 'README.md', text: 'by octocat' },
      { path: 'x.md', text: 'octocat/HoloHQ-private' },
    ], ['octocat'], allowed, opts)
    expect(bad.map((x) => x.path)).toEqual(['README.md', 'x.md'])
  })

  it('the allow-list does not hide e-mails or paths on the same line', () => {
    const allowed = [/octocat\/HoloHQ(?:\.git)?(?![\w.-])/g]
    const opts = { licenseAllowed: [/octocat/gi] }
    const f = audit([
      { path: 'LICENSE', text: 'Copyright octocat <octocat@gmail' + '.com>' },
      { path: 'a.md', text: `octocat/HoloHQ ${U}bobby/x` },
    ], ['octocat'], allowed, opts)
    expect(f.map((x) => x.term)).toEqual(['email octocat@gmail' + '.com', `home path ${U}bobby`])
  })

  it('flags Windows and POSIX home paths except the placeholder names', () => {
    const bad = [`${WIN}bob\\x`, 'c:' + '/users/bob/x', `${U}bob/p`, `${H}bob/p`, `${WIN}bob`.replaceAll('\\', '\\\\')]
    for (const t of bad) expect(one(t), t).toHaveLength(1)
    const ok = [`${WIN}me\\x`, `${U}me/p`, `${H}you/p`, `${H}user/p`, `${H}runner/work`, `${H}<user>/p`, `${U}USER/p`, `${WIN}ada\\x`]
    for (const t of ok) expect(one(t), t).toHaveLength(0)
  })

  it('flags the path forms the first version missed', () => {
    const bad = [
      `HOME=${U}bobby`,
      `"${H}bobby"`,
      `'${H}bobby'`,
      `${H}bobby`,
      'C%3A%5C' + 'Users%5Cbobby%5Cx',
      'x=%2F' + 'Users%2Fbobby%2Fx',
      '/mnt/c/' + 'Users/bobby/x',
      'C:' + '\\Documents and Settings\\bobby\\x',
      'C:' + '\\\\u005cUsers\\bobby', // escaped separator, old guard case
      'C:' + '\\\\\\\\u005cUsers\\\\bobby',
      'C:' + '\\u005cUsers\\bobby',
      'C:' + '\\x5cUsers\\bobby',
    ]
    for (const t of bad) expect(one(t), t).not.toHaveLength(0)
  })

  it('does not take URL schemes for drive letters', () => {
    expect(one('see https://users.example.org and file:///x')).toHaveLength(0)
  })

  it('flags e-mail addresses except noreply, placeholders and the git ssh user', () => {
    const bad = one('mail bob@corp' + '.io\nalso alice@gmail' + '.com')
    expect(bad.map((x) => x.term)).toEqual(['email bob@corp' + '.io', 'email alice@gmail' + '.com'])
    const ok = one('123+bob@users.noreply.github.com noreply@anthropic.com a@example.com b@example.org git@github.com:o/r.git react@18.3.1')
    expect(ok).toEqual([])
  })

  it('flags docs/superpowers/ and .superpowers/ paths', () => {
    const f = audit([
      { path: 'docs/superpowers/plans/x.md', text: 'clean' },
      { path: '.superpowers/a.json', text: 'clean' },
      { path: 'docs/guide.md', text: 'clean' },
    ])
    expect(f.map((x) => x.path)).toEqual(['docs/superpowers/plans/x.md', '.superpowers/a.json'])
  })

  it('skips content when text is null but still checks the name', () => {
    const f = audit([
      { path: 'shots/alice-secret.png', text: null },
      { path: 'shots/ok.gif', text: null },
    ], ['alice-secret'])
    expect(f).toEqual([{ path: 'shots/alice-secret.png', line: 0, term: 'alice-secret' }])
  })

  it('searches binary bytes for terms and e-mails, not for paths', () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]), Buffer.from('tEXtComment\0made by Alice-Secret bob@corp' + '.io ' + `${U}bobby/`, 'latin1')])
    const f = audit([decodeFile('shot.png', png)], ['alice-secret'])
    expect(f.map((x) => x.term)).toEqual(['alice-secret', 'email bob@corp' + '.io'])
  })

  it('decodes UTF-16 files that start with a BOM', () => {
    const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('x\nAlice-Secret\n', 'utf16le')])
    const be = Buffer.from(le).subarray(2)
    be.swap16()
    const f = audit([decodeFile('a.txt', le), decodeFile('b.txt', Buffer.concat([Buffer.from([0xfe, 0xff]), be]))], ['alice-secret'])
    expect(f).toEqual([{ path: 'a.txt', line: 2, term: 'alice-secret' }, { path: 'b.txt', line: 2, term: 'alice-secret' }])
  })
})

describe('audit-public CLI', () => {
  const dirs: string[] = []
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

  const repo = (files: Record<string, string | Buffer>, init = true): string => {
    const d = mkdtempSync(join(tmpdir(), 'audit-'))
    dirs.push(d)
    for (const [p, c] of Object.entries(files)) {
      mkdirSync(dirname(join(d, p)), { recursive: true })
      writeFileSync(join(d, p), c)
    }
    if (init) {
      execFileSync('git', ['init', '-q'], { cwd: d })
      execFileSync('git', ['add', '-A'], { cwd: d, stdio: 'ignore' })
    }
    return d
  }
  const termsFile = (content: string | Buffer): string => {
    const d = mkdtempSync(join(tmpdir(), 'terms-'))
    dirs.push(d)
    const f = join(d, 'terms.txt')
    writeFileSync(f, content)
    return f
  }
  const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
  const pkg = JSON.stringify({ repository: { url: 'git+https://github.com/octocat/HoloHQ.git' } })

  it('exits 0 with "audit: clean" on a clean tree', () => {
    const d = repo({ 'package.json': pkg, 'a.md': 'hello octocat/HoloHQ', LICENSE: 'Copyright octocat' })
    const r = run(d, '--terms', termsFile('# comment\nalice-secret\n'))
    expect(r.stdout).toBe('audit: 1 term(s) loaded\naudit: clean\n')
    expect(r.status).toBe(0)
  })

  it('exits 1 and lists file:line: term; untracked files are ignored', () => {
    const d = repo({ 'package.json': pkg, 'src/a.md': 'x\nAlice-Secret', 'img/p.png': Buffer.from([0x89, 0, 1]) })
    writeFileSync(join(d, 'untracked.md'), 'alice-secret')
    const r = run(d, '--terms', termsFile('alice-secret\nsecret-project\n'))
    expect(r.stdout).toBe('audit: 2 term(s) loaded\nsrc/a.md:2: alice-secret\naudit: 1 finding(s)\n')
    expect(r.status).toBe(1)
  })

  it('finds a term inside a PNG tEXt chunk', () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('tEXtComment\0Alice-Secret', 'latin1')])
    const d = repo({ 'package.json': pkg, 'img/p.png': png })
    const r = run(d, '--terms', termsFile('alice-secret'))
    expect(r.stdout).toContain('img/p.png:3: alice-secret')
    expect(r.status).toBe(1)
  })

  it('reads a UTF-16 terms file with a BOM', () => {
    const d = repo({ 'package.json': pkg, 'a.md': 'Alice-Secret' })
    const t = termsFile(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('alice-secret\r\n', 'utf16le')]))
    const r = run(d, '--terms', t)
    expect(r.stdout).toContain('1 term(s) loaded')
    expect(r.stdout).toContain('a.md:1: alice-secret')
    expect(r.status).toBe(1)
  })

  it('rejects a terms file that is not valid text (UTF-16 without BOM)', () => {
    const d = repo({ 'package.json': pkg, 'a.md': 'Alice-Secret' })
    const r = run(d, '--terms', termsFile(Buffer.from('alice-secret\n', 'utf16le')))
    expect(r.status).toBe(2)
    expect(r.stdout).not.toContain('clean')
  })

  it('exits 2 when no term is loaded, unless --allow-empty-terms', () => {
    const d = repo({ 'package.json': pkg, 'a.md': 'hello' })
    const t = termsFile('# only a comment\n\n')
    const r = run(d, '--terms', t)
    expect(r.status).toBe(2)
    expect(r.stdout).toContain('0 term(s) loaded')
    const ok = run(d, '--terms', t, '--allow-empty-terms')
    expect(ok.status).toBe(0)
    expect(ok.stdout).toContain('audit: clean')
  })

  it('--walk audits every file without git and skips node_modules', () => {
    const d = repo({
      'package.json': pkg,
      'dist/a.js': 'x\nAlice-Secret',
      'node_modules/dep/index.js': 'alice-secret',
      '.hidden/b.txt': 'alice-secret',
    }, false)
    const r = run(d, '--terms', termsFile('alice-secret'), '--walk')
    expect(r.stdout).toBe('audit: 1 term(s) loaded\n.hidden/b.txt:1: alice-secret\ndist/a.js:2: alice-secret\naudit: 2 finding(s)\n')
    expect(r.status).toBe(1)
  })

  it('treats a NUL byte as binary (no path rules) but still searches it as bytes', () => {
    const d = repo({ 'package.json': pkg, 'blob.dat': Buffer.from(`${U}bobby/ alice-secret\0`) })
    const r = run(d, '--terms', termsFile('alice-secret'))
    expect(r.stdout).toContain('blob.dat:1: alice-secret')
    expect(r.stdout).not.toContain('home path')
  })

  it('exits 1 when the folder is not a git repository', () => {
    const d = repo({ 'a.md': 'x' }, false)
    const r = run(d, '--terms', termsFile('x'))
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('not a git repository')
  })

  it('exits 2 on usage errors', () => {
    expect(run().status).toBe(2)
    expect(run('.').status).toBe(2)
    expect(run('.', '--terms', join(tmpdir(), 'no-such-terms-file.txt')).status).toBe(2)
  })
})

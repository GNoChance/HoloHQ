// Pre-publication leak audit.
// Usage: node scripts/audit-public.mjs <dir> --terms <file> [--walk] [--allow-empty-terms]
// Audits the files tracked by git in <dir> (or, with --walk, every file under <dir> except
// node_modules and .git: use it on an extracted `npm pack`). Forbidden terms are read from
// the --terms file (one per line, `#` comments allowed; UTF-8 or UTF-16 with BOM), which is
// kept outside the public repository: this script contains no personal term itself.
// Matching ignores case and accents (both sides are NFD-folded) and also runs on a decoded
// view of each line (\uXXXX, \xXX and %XX escapes). A term split across two lines is NOT
// detected. Binary files are searched as bytes (latin1, or UTF-16 when they start with a
// BOM) for terms and e-mails; their names are always checked.
// Exit codes: 0 clean, 1 findings (or not a git repository), 2 usage error / no terms loaded.
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BINARY_EXT = new Set(['.png', '.gif', '.jpg', '.jpeg', '.webp', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.pdf', '.zip', '.tgz'])
const FORBIDDEN_PATHS = ['docs/superpowers/', '.superpowers/']
const OK_HOME_NAMES = new Set(['me', 'you', 'user', 'runner', '<user>', 'ada'])
const OK_EMAIL = [/^git@github\.com$/i, /@users\.noreply\.github\.com$/i, /^noreply@anthropic\.com$/i, /@example\.(com|org)$/i]
const EMAIL_RE = /[\w.+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g
// Windows profile (either slash direction, escaped or not) and POSIX home directories
// (also under /mnt/<drive> and /cygdrive/<drive>).
const WIN_HOME_RE = /(?<![A-Za-z])[a-z]:[\\/]+(?:users|documents and settings)(?:[\\/]+([^\\/\s'"`]*))?/gi
const POSIX_HOME_RE = /(?:^|[^\w.-])(\/(?:(?:mnt|cygdrive)\/[a-z]\/)?(?:Users|home)\/([^\\/\s'"`]+))(?=[\\/\s'"`]|$)/g

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const hex = (_, h) => String.fromCharCode(parseInt(h, 16))
/** Decodes \uXXXX, \xXX and %XX escapes. */
const decode = (s) => s.replace(/\\u([0-9a-fA-F]{4})/g, hex).replace(/\\x([0-9a-fA-F]{2})/g, hex).replace(/%([0-9a-fA-F]{2})/g, hex)

/** @returns {{path:string,line:number,term:string}[]} */
export function auditTree(files, terms, allowed, opts = {}) {
  const findings = []
  const seen = new Set()
  const add = (path, line, term) => {
    const k = `${path}\0${line}\0${term}`
    if (seen.has(k)) return
    seen.add(k)
    findings.push({ path, line, term })
  }
  const folded = terms.map((t) => [t, fold(t)]).filter(([, f]) => f)
  // `binary`: content search only (terms + e-mails), no path rules on raw bytes.
  const check = (rel, line, text, extraAllowed, binary) => {
    const view = decode(text)
    for (const v of view === text ? [text] : [text, view]) {
      let clean = v
      for (const re of [...allowed, ...extraAllowed]) clean = clean.replace(re, '')
      const f = fold(clean)
      for (const [t, ft] of folded) if (f.includes(ft)) add(rel, line, t)
      // E-mail and path rules see the raw line: the allow-list only applies to terms.
      for (const m of v.matchAll(EMAIL_RE)) {
        // In binary bytes, ignore implausibly short candidates (random compressed data).
        if (binary && !/^[\w.+-]{3,}@[A-Za-z0-9-]{2,}\./.test(m[0])) continue
        if (!OK_EMAIL.some((re) => re.test(m[0]))) add(rel, line, `email ${m[0]}`)
      }
      if (binary) continue
      for (const m of v.matchAll(WIN_HOME_RE)) {
        if (!OK_HOME_NAMES.has((m[1] ?? '').toLowerCase())) add(rel, line, `home path ${m[0]}`)
      }
      for (const m of v.matchAll(POSIX_HOME_RE)) {
        if (!OK_HOME_NAMES.has(m[2].toLowerCase())) add(rel, line, `home path ${m[1]}`)
      }
    }
  }
  for (const f of files) {
    const rel = f.path.split('\\').join('/')
    const extra = rel === 'LICENSE' ? (opts.licenseAllowed ?? []) : []
    // The path itself is always checked (line 0), binary or not.
    check(rel, 0, rel, [], false)
    if (FORBIDDEN_PATHS.some((p) => rel.startsWith(p) || rel.includes('/' + p))) add(rel, 0, 'unpublished path')
    if (f.text == null) continue
    f.text.split(/\r?\n/).forEach((line, i) => check(rel, i + 1, line, extra, f.binary === true))
  }
  return findings
}

export function isBinary(rel, buf) {
  return BINARY_EXT.has(path.extname(rel).toLowerCase()) || buf.subarray(0, 8192).includes(0)
}

/** Text of a UTF-16 buffer with a BOM, or null. */
function utf16(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le')
  if (buf[0] === 0xfe && buf[1] === 0xff) return Buffer.from(buf.subarray(2)).swap16().toString('utf16le')
  return null
}

/** `{path, text, binary}` for a file's bytes: binaries are read as latin1 (or UTF-16 with a BOM). */
export function decodeFile(rel, buf) {
  const u = utf16(buf)
  if (u != null) return { path: rel, text: u, binary: false }
  if (isBinary(rel, buf)) return { path: rel, text: buf.toString('latin1'), binary: true }
  return { path: rel, text: buf.toString('utf8'), binary: false }
}

export function readTerms(text) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
}

/** Terms from the bytes of a terms file; throws when the encoding looks wrong. */
export function decodeTermsFile(buf) {
  let text = utf16(buf)
  if (text == null) text = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? buf.subarray(3).toString('utf8') : buf.toString('utf8')
  if (text.includes('\0') || text.includes('\ufffd')) throw new Error('terms file is not valid UTF-8 or UTF-16 text')
  return readTerms(text.replace(/^\ufeff/, ''))
}

/** Owner of the public repository, from package.json `repository.url`. */
export function ownerFromPackage(dir) {
  try {
    const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))
    const url = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
    return /github\.com[/:]([^/]+)\/HoloHQ/i.exec(url ?? '')?.[1] ?? null
  } catch {
    return null
  }
}

/** Terms + allow-rules for `dir`: the owner (from package.json) is forbidden except as `<owner>/HoloHQ`, and in LICENSE. */
export function buildRules(dir, baseTerms) {
  const terms = [...baseTerms]
  const allowed = []
  const licenseAllowed = []
  const owner = ownerFromPackage(dir)
  if (owner) {
    if (!terms.some((t) => t.toLowerCase() === owner.toLowerCase())) terms.push(owner)
    allowed.push(new RegExp(`${escapeRe(owner)}/HoloHQ(?:\\.git)?(?![\\w.-])`, 'g'))
    licenseAllowed.push(new RegExp(escapeRe(owner), 'gi'))
  }
  return { terms, allowed, opts: { licenseAllowed } }
}

function walkDir(dir, rel = '', out = []) {
  for (const e of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue
    const r = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) walkDir(dir, r, out)
    else out.push(r)
  }
  return out
}

function main(argv) {
  const args = argv.slice(2)
  const ti = args.indexOf('--terms')
  const walk = args.includes('--walk')
  const allowEmpty = args.includes('--allow-empty-terms')
  const dir = args.find((a, i) => !a.startsWith('--') && i !== ti + 1)
  const termsFile = ti >= 0 ? args[ti + 1] : undefined
  if (!dir || !termsFile || !existsSync(termsFile)) {
    console.error('usage: node scripts/audit-public.mjs <dir> --terms <file> [--walk] [--allow-empty-terms]')
    return 2
  }
  let fileTerms
  try {
    fileTerms = decodeTermsFile(readFileSync(termsFile))
  } catch (e) {
    console.error(`audit: ${e.message}`)
    return 2
  }
  console.log(`audit: ${fileTerms.length} term(s) loaded`)
  if (!fileTerms.length && !allowEmpty) {
    console.error('audit: no terms loaded (pass --allow-empty-terms to run the generic checks only)')
    return 2
  }
  let rels
  if (walk) {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      console.error(`audit: ${dir} is not a directory`)
      return 2
    }
    rels = walkDir(dir)
  } else {
    try {
      rels = execFileSync('git', ['-C', dir, 'ls-files', '-z'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 }).split('\0').filter(Boolean)
    } catch {
      console.error(`audit: ${dir} is not a git repository`)
      return 1
    }
  }
  const files = rels.flatMap((rel) => {
    const full = path.join(dir, rel)
    return existsSync(full) && statSync(full).isFile() ? [decodeFile(rel, readFileSync(full))] : []
  })
  const { terms, allowed, opts } = buildRules(dir, fileTerms)
  const findings = auditTree(files, terms, allowed, opts)
  for (const f of findings) console.log(`${f.path}:${f.line}: ${f.term}`)
  console.log(findings.length ? `audit: ${findings.length} finding(s)` : 'audit: clean')
  return findings.length ? 1 : 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv)

/**
 * Faux `run` du mode démo : répond, à partir du jeu de données, à chaque forme de commande git/gh que le serveur
 * émet (voir `grep -rn "run(" server`). Rien n'est jamais exécuté. Une commande non reconnue renvoie `code: 1`
 * et est notée dans `misses` (journalisé à l'arrêt de la démo).
 */
import { LABEL_SETS } from '../../shared/labels.js'
import type { Run } from '../exec.js'
import { DEMO_OWNER, DEMO_PROJECTS, DEMO_REMOTE_ONLY, daysAgoIso, demoPath, type DemoIdea, type DemoProject } from './data.js'

type Out = Awaited<ReturnType<Run>>
export type DemoRun = Run & { misses: string[] }

const EN = LABEL_SETS.en
/** Format des `git log` du serveur (git/status.ts, routes/projects.ts). */
const LOG_FORMAT = '--format=%h%x1f%cI%x1f%s'
/** Hash complet (40 caractères) d'un faux commit : le court en préfixe, comme dans un vrai dépôt. */
const fullHash = (p: DemoProject, i: number): string => fakeHash(`${p.name}:${i}`).padEnd(40, '0')
const FILES = ['src/index.ts', 'src/app.ts', 'README.md', 'src/styles.css', 'package.json']

const ok = (stdout = ''): Out => ({ stdout, stderr: '', code: 0 })
const fail = (stderr: string, code = 1): Out => ({ stdout: '', stderr, code })
const json = (v: unknown): Out => ok(JSON.stringify(v))
const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])
/** Valeur qui suit `name` dans les arguments. */
const flag = (args: string[], name: string): string | undefined => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

/** Empreinte stable (FNV-1a) : de faux hash de commit identiques d'un lancement à l'autre. */
function fakeHash(s: string): string {
  let h = 0x811c9dc5
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0
  return h.toString(16).padStart(8, '0').slice(0, 7)
}

const byPath = (path: string | undefined): DemoProject | undefined => DEMO_PROJECTS.find((p) => demoPath(p.name) === path)
/** Projet de la démo publié sur GitHub, d'après `owner/name`. */
function bySlug(slug: string | undefined): DemoProject | undefined {
  const [owner, name] = (slug ?? '').split('/')
  if (owner?.toLowerCase() !== DEMO_OWNER) return undefined
  return DEMO_PROJECTS.find((p) => p.github && p.name.toLowerCase() === name?.toLowerCase())
}
const issueUrl = (p: DemoProject, n: number): string => `https://github.com/${DEMO_OWNER}/${p.name}/issues/${n}`

const ideaLabels = (i: DemoIdea): string[] => [
  EN.idea,
  ...(i.theme ? [`${EN.themePrefix}${i.theme}`] : []),
  ...(i.effort ? [`effort:${i.effort}`] : []),
  ...(i.impact ? [EN.impact[i.impact]] : []),
]

interface DemoIssue { number: number; title: string; state: 'OPEN' | 'CLOSED'; labels: string[]; milestone: number | null; kind: 'journal' | 'sprint' | 'idea' }
/** Tickets d'un projet, numérotés : journal (#1), puis le jalon, puis les idées. */
function issuesOf(p: DemoProject): DemoIssue[] {
  let n = 0
  const out: DemoIssue[] = []
  if (p.journal) out.push({ number: ++n, title: EN.journalTitle, state: 'OPEN', labels: ['journal'], milestone: null, kind: 'journal' })
  for (const i of p.sprint?.issues ?? []) out.push({ number: ++n, title: i.title, state: i.closed ? 'CLOSED' : 'OPEN', labels: i.labels ?? [], milestone: 1, kind: 'sprint' })
  for (const i of p.ideas ?? []) out.push({ number: ++n, title: i.title, state: 'OPEN', labels: ideaLabels(i), milestone: null, kind: 'idea' })
  return out
}
const rawIssue = (p: DemoProject, i: DemoIssue) => ({
  number: i.number,
  title: i.title,
  url: issueUrl(p, i.number),
  state: i.state,
  labels: { nodes: i.labels.map((name) => ({ name })) },
  milestone: i.milestone === null ? null : { number: i.milestone },
})

/** Labels du dépôt : la convention complète (jeu anglais) quand le projet a un journal, sinon ceux de GitHub par défaut. */
function labelsOf(p: DemoProject): string[] {
  const base = ['bug', 'documentation', 'enhancement']
  if (!p.journal) return base
  const themes = issuesOf(p).flatMap((i) => i.labels.filter((l) => l.startsWith(EN.themePrefix)))
  return [...new Set([...base, EN.idea, 'effort:S', 'effort:M', 'effort:L', ...Object.values(EN.impact), 'journal', ...themes])]
}

function milestone(p: DemoProject, now: Date) {
  const s = p.sprint!
  const issues = issuesOf(p).filter((i) => i.kind === 'sprint')
  const closed = issues.filter((i) => i.state === 'CLOSED').length
  return {
    number: 1,
    title: s.title,
    dueOn: s.dueInDays === null ? null : daysAgoIso(now, -s.dueInDays),
    createdAt: daysAgoIso(now, s.createdDaysAgo),
    open: issues.length - closed,
    closed,
  }
}

function journalBody(p: DemoProject, now: Date): string {
  const j = p.journal!
  return `## Session ${daysAgoIso(now, j.daysAgo).slice(0, 10)}\n**Done:** ${j.done}\n**Left:** ${j.left}\n**Next:** ${j.next}`
}

const PR_TITLES = ['Add dark theme toggle', 'Fix crash on empty save file', 'Refactor input handling', 'Update dependencies', 'Improve onboarding copy']
/** PR ouvertes fictives, de la plus récente à la plus ancienne (un brouillon, un auteur absent). */
const demoPrs = (p: DemoProject, now: Date) =>
  Array.from({ length: Math.min(p.openPrs ?? 0, 5) }, (_, i) => ({
    number: 40 - i,
    title: PR_TITLES[i % PR_TITLES.length],
    url: `https://github.com/${DEMO_OWNER}/${p.name}/pull/${40 - i}`,
    isDraft: i === 1,
    author: i === 2 ? null : { login: i % 2 === 0 ? 'demo-dev' : 'demo-helper' },
    createdAt: daysAgoIso(now, i + 1),
  }))
/** Commentaires du journal, du plus ancien au plus récent (ordre de GitHub) : deux sessions antérieures fictives, puis la dernière. */
function journalComments(p: DemoProject, n: number, now: Date) {
  const j = p.journal!
  const older = [j.daysAgo + 14, j.daysAgo + 7].map((d, i) => ({
    body: `## Session ${daysAgoIso(now, d).slice(0, 10)}\n**Done:** early groundwork\n**Left:** most of the polish\n**Next:** pick the next small step`,
    url: `${issueUrl(p, n)}#issuecomment-${n}000${i + 2}`,
    createdAt: daysAgoIso(now, d),
  }))
  return [...older, { body: journalBody(p, now), url: `${issueUrl(p, n)}#issuecomment-${n}0001`, createdAt: daysAgoIso(now, j.daysAgo) }]
}

// ---- git ----


function statusText(p: DemoProject): string {
  const upstream = p.ahead === null ? '' : `...origin/${p.branch}${p.ahead > 0 ? ` [ahead ${p.ahead}]` : ''}`
  const lines = [`## ${p.branch}${upstream}`]
  for (let i = 0; i < p.modified; i++) lines.push(` M ${FILES[i % FILES.length]}`)
  for (let i = 0; i < p.untracked; i++) lines.push(`?? notes-${i + 1}.md`)
  return lines.join('\n') + '\n'
}

function logText(p: DemoProject, n: number, now: Date): string {
  return p.commits
    .slice(0, n)
    .map(([daysAgo, subject], i) => `${fakeHash(`${p.name}:${i}`)}\x1f${daysAgoIso(now, daysAgo)}\x1f${subject}\n`)
    .join('')
}

/** `git rev-list --max-count=8 HEAD --not --remotes` : les commits d'avance ; sans amont (ahead null), tous ceux d'un projet publié. */
function unpushedText(p: DemoProject): string {
  const n = p.ahead ?? p.commits.length
  return p.commits.slice(0, Math.min(n, 8)).map((_, i) => `${fullHash(p, i)}\n`).join('')
}

function git(args: string[], now: Date): Out | null {
  if (same(args, ['--version'])) return ok('git version 2.47.0\n')
  if (args[0] === '-C') {
    const p = byPath(args[1])
    if (!p) return null
    const rest = args.slice(2).filter((a) => a !== '--no-optional-locks')
    if (same(rest, ['remote', 'get-url', 'origin'])) return p.github ? ok(`https://github.com/${DEMO_OWNER}/${p.name}.git\n`) : fail("error: No such remote 'origin'", 2)
    // L'étage (routes/floor.ts) : worktrees et date du dernier commit.
    if (same(rest, ['worktree', 'list', '--porcelain'])) return ok(`worktree ${demoPath(p.name)}\n`)
    if (same(rest, ['log', '-1', '--format=%cI'])) return ok(p.commits.length ? `${daysAgoIso(now, p.commits[0][0])}\n` : '')
    // Remotes du dépôt (routes/projects.ts) : `origin` seulement pour un projet publié.
    if (same(rest, ['remote'])) return ok(p.github ? 'origin\n' : '')
    if (same(rest, ['rev-list', '--max-count=8', 'HEAD', '--not', '--remotes'])) return ok(unpushedText(p))
    if (same(rest, ['status', '--porcelain=v1', '--branch'])) return ok(statusText(p))
    if (rest.length === 3 && rest[0] === 'log' && /^-\d+$/.test(rest[1]) && rest[2] === LOG_FORMAT) return ok(logText(p, Number(rest[1].slice(1)), now))
    return null
  }
  // Nouveau projet (actions/newProject.ts), dans son dossier.
  if (same(args, ['init', '-b', 'main']) || same(args, ['add', '.']) || (args.length === 3 && args[0] === 'commit' && args[1] === '-m')) return ok()
  return null
}

// ---- gh ----

function graphql(rest: string[], now: Date): Out | null {
  const vars: Record<string, string> = {}
  for (let i = 0; i < rest.length; i += 2) {
    const kv = rest[i + 1]
    if ((rest[i] !== '-f' && rest[i] !== '-F') || kv === undefined || !kv.includes('=')) return null
    vars[kv.slice(0, kv.indexOf('='))] = kv.slice(kv.indexOf('=') + 1)
  }
  const q = vars.query ?? ''
  const data = (d: unknown): Out => json({ data: d })

  // Dépôts du compte (github/repos.ts).
  if (q.includes('repositoryOwner(')) {
    if (vars.owner?.toLowerCase() !== DEMO_OWNER) return data({ repositoryOwner: null })
    const pr = (n = 0) => ({ totalCount: n })
    const nodes = [
      ...DEMO_PROJECTS.filter((p) => p.github).map((p) => ({ name: p.name, isPrivate: !!p.isPrivate, isFork: false, isArchived: false, pushedAt: daysAgoIso(now, p.commits[0][0]), pullRequests: pr(p.openPrs) })),
      ...DEMO_REMOTE_ONLY.map((r) => ({ name: r.name, isPrivate: r.isPrivate, isFork: r.isFork, isArchived: r.isArchived, pushedAt: daysAgoIso(now, r.pushedDaysAgo), pullRequests: pr() })),
    ]
      .map((n) => ({ ...n, url: `https://github.com/${DEMO_OWNER}/${n.name}` }))
      .sort((a, b) => Date.parse(b.pushedAt) - Date.parse(a.pushedAt))
    return data({ repositoryOwner: { repositories: { nodes } } })
  }

  const p = bySlug(`${vars.owner}/${vars.name}`)
  // Tickets du jalon courant (github/project.ts, SPRINT_QUERY).
  if (q.includes('milestone(number:')) {
    if (!p) return data({ repository: null })
    const ok1 = p.sprint && vars.number === '1'
    return data({ repository: { milestone: ok1 ? { issues: { nodes: issuesOf(p).filter((i) => i.kind === 'sprint').map((i) => rawIssue(p, i)) } } : null } })
  }
  // Détail d'un projet (github/project.ts, QUERY).
  if (q.includes('milestones(states: OPEN')) {
    if (!p) return data({ repository: null })
    const issues = issuesOf(p)
    const journal = issues.find((i) => i.kind === 'journal')
    const m = p.sprint ? milestone(p, now) : null
    return data({
      repository: {
        milestones: { nodes: m ? [{ ...m, open: { totalCount: m.open }, closed: { totalCount: m.closed } }] : [] },
        ideas: { nodes: issues.filter((i) => i.kind === 'idea').map((i) => rawIssue(p, i)) },
        bugs: { totalCount: p.bugs ?? 0 },
        pullRequests: { totalCount: p.openPrs ?? 0, nodes: demoPrs(p, now) },
        journal: {
          nodes: journal
            ? [{ number: journal.number, url: issueUrl(p, journal.number), comments: { nodes: journalComments(p, journal.number, now) } }]
            : [],
        },
        label: p.journal ? { name: 'journal' } : null,
      },
    })
  }
  // Épinglage du journal (github/write.ts).
  if (q.includes('pinIssue(')) return data({ pinIssue: { issue: { number: 1 } } })
  return null
}

function gh(args: string[], now: Date): Out | null {
  if (same(args, ['--version'])) return ok('gh version 2.63.0\n')
  if (same(args, ['auth', 'status'])) return ok(`github.com\n  Logged in to github.com account ${DEMO_OWNER}\n`)
  if (same(args, ['api', 'user', '-q', '.login'])) return ok(`${DEMO_OWNER}\n`)
  if (args[0] === 'api' && args[1] === 'graphql') return graphql(args.slice(2), now)

  // Jalons en REST (github/write.ts) : liste des ouverts, ou création.
  if (args[0] === 'api') {
    const m = /^repos\/([^/]+\/[^/?]+)\/milestones(\?state=open&per_page=50)?$/.exec(args[1] ?? '')
    const p = bySlug(m?.[1])
    if (!m || !p) return null
    const raw = (x: ReturnType<typeof milestone>) => ({ number: x.number, title: x.title, due_on: x.dueOn, created_at: x.createdAt, open_issues: x.open, closed_issues: x.closed })
    if (m[2]) return args.length === 2 ? json(p.sprint ? [raw(milestone(p, now))] : []) : null
    const title = args.slice(2).find((a) => a.startsWith('title='))?.slice('title='.length)
    if (!title) return null
    const due = args.slice(2).find((a) => a.startsWith('due_on='))?.slice('due_on='.length) ?? null
    return json({ number: p.sprint ? 2 : 1, title, due_on: due, created_at: now.toISOString(), open_issues: 0, closed_issues: 0 })
  }

  if (args[0] === 'label') {
    const p = bySlug(flag(args, '-R'))
    if (!p) return null
    if (args[1] === 'list') return json(labelsOf(p).map((name) => ({ name })))
    if (args[1] === 'create') return ok()
    return null
  }

  if (args[0] === 'issue') {
    const p = bySlug(flag(args, '-R'))
    if (!p) return null
    const issues = issuesOf(p)
    if (args[1] === 'create') return ok(`${issueUrl(p, issues.length + 1)}\n`)
    if (args[1] === 'edit') return ok()
    if (args[1] === 'list' && flag(args, '--label') === 'journal') {
      const j = issues.find((i) => i.kind === 'journal')
      return json(j ? [{ number: j.number, url: issueUrl(p, j.number) }] : [])
    }
    if (args[1] === 'view') {
      const n = Number(args[2])
      const field = flag(args, '--json')
      if (field === 'id') return json({ id: `I_demo_${n}` })
      if (field === 'labels') return json({ labels: (issues.find((i) => i.number === n)?.labels ?? []).map((name) => ({ name })) })
    }
    return null
  }

  if (args[0] === 'repo') {
    // Existence d'un dépôt avant création (actions/newProject.ts).
    if (args[1] === 'view') {
      const [owner, name] = (args[2] ?? '').split('/')
      const known = owner?.toLowerCase() === DEMO_OWNER && [...DEMO_PROJECTS.filter((p) => p.github), ...DEMO_REMOTE_ONLY].some((r) => r.name === name)
      return known ? json({ name }) : fail(`GraphQL: Could not resolve to a Repository with the name '${args[2]}'.`)
    }
    if (args[1] === 'clone' || args[1] === 'create') return ok()
    return null
  }
  return null
}

function answer(cmd: string, args: string[], now: Date): Out | null {
  switch (cmd) {
    case 'git':
      return git(args, now)
    case 'gh':
      return gh(args, now)
    // Détection des outils (setup/tools.ts) : `claude --version`, ou `where claude` sous Windows.
    case 'claude':
      return same(args, ['--version']) ? ok('1.0.0 (demo)\n') : null
    case 'where':
      return same(args, ['claude']) ? ok('claude.cmd\n') : null
  }
  return null
}

export function demoRun(now: () => Date): DemoRun {
  const misses: string[] = []
  const run: Run = async (cmd, args) => {
    const out = answer(cmd, args, now())
    if (out) return out
    misses.push([cmd, ...args].join(' '))
    return fail(`Demo mode: no answer for "${cmd}"`)
  }
  return Object.assign(run, { misses })
}

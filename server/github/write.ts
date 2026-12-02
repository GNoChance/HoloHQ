import type { LabelSet } from '../../shared/labels.js'
import { parseImpact } from '../../shared/labels.js'
import { journalTemplate } from '../domain/journal.js'
import type { Effort, Impact, IssueRef, Milestone, RepoRef } from '../../shared/types.js'
import type { Run } from '../exec.js'
import { GhError, ghGraphql, ghJson } from './gh.js'
import { ensureLabels, standardLabels } from './labels.js'

const slug = (r: RepoRef): string => `${r.owner}/${r.name}`

export interface IdeaLabels { theme?: string; effort?: Effort; impact?: Impact }

const labelsOf = (set: LabelSet, l: IdeaLabels): string[] => [
  ...(l.theme ? [`${set.themePrefix}${l.theme}`] : []),
  ...(l.effort ? [`effort:${l.effort}`] : []),
  ...(l.impact ? [set.impact[l.impact]] : []),
]

/** Préfixes de thème des deux jeux et tous les impacts : retirés à la réécriture pour ne jamais en laisser deux. */
const THEME_PREFIXES = ['thème:', 'theme:']
const startsWithAny = (name: string, prefixes: string[]): boolean => prefixes.some((p) => name.toLowerCase().startsWith(p))

async function gh(run: Run, args: string[]): Promise<string> {
  const r = await run('gh', args)
  if (r.code !== 0) throw new GhError(r.stderr.trim() || `gh failed (code ${r.code})`, r.code)
  return r.stdout
}

function parseIssueUrl(out: string): { number: number; url: string } {
  const url = out.trim().split(/\s+/).pop() ?? ''
  const n = Number(url.match(/\/issues\/(\d+)$/)?.[1])
  if (!Number.isInteger(n)) throw new GhError(`Unexpected gh output: ${out.trim()}`, 0)
  return { number: n, url }
}

export async function createIdea(run: Run, repo: RepoRef, set: LabelSet, a: { title: string } & IdeaLabels): Promise<IssueRef> {
  const labels = [set.idea, ...labelsOf(set, a)]
  await ensureLabels(run, repo, set, labels)
  const out = await gh(run, ['issue', 'create', '-R', slug(repo), '--title', a.title, '--body', '', '--label', labels.join(',')])
  const { number, url } = parseIssueUrl(out)
  return { number, title: a.title, url, state: 'OPEN', labels, milestone: null }
}

export async function setIdeaLabels(run: Run, repo: RepoRef, set: LabelSet, number: number, l: IdeaLabels): Promise<void> {
  const add = labelsOf(set, l)
  if (add.length === 0) return
  await ensureLabels(run, repo, set, add)
  const cur = await ghJson<{ labels: Array<{ name: string }> }>(run, ['issue', 'view', String(number), '-R', slug(repo), '--json', 'labels'])
  const prefixes = [...(l.theme ? THEME_PREFIXES : []), ...(l.effort ? ['effort:'] : [])]
  // Impact : seulement les six valeurs connues, jamais un `impact:*` libre de l'utilisateur.
  const isOldImpact = (n: string): boolean => !!l.impact && parseImpact(n) !== null
  const keep = new Set(add.map((n) => n.toLowerCase()))
  const remove = cur.labels.map((x) => x.name).filter((n) => (startsWithAny(n, prefixes) || isOldImpact(n)) && !keep.has(n.toLowerCase()))
  const args = ['issue', 'edit', String(number), '-R', slug(repo)]
  for (const n of remove) args.push('--remove-label', n)
  for (const n of add) args.push('--add-label', n)
  await gh(run, args)
}

export async function addToSprint(run: Run, repo: RepoRef, number: number, milestoneTitle: string): Promise<void> {
  await gh(run, ['issue', 'edit', String(number), '-R', slug(repo), '--milestone', milestoneTitle])
}

interface RawMilestone { number: number; title: string; due_on: string | null; created_at: string; open_issues: number; closed_issues: number }
const toMilestone = (m: RawMilestone): Milestone => ({ number: m.number, title: m.title, dueOn: m.due_on, createdAt: m.created_at, open: m.open_issues, closed: m.closed_issues })

export async function listOpenMilestones(run: Run, repo: RepoRef): Promise<Milestone[]> {
  const raw = await ghJson<RawMilestone[]>(run, ['api', `repos/${slug(repo)}/milestones?state=open&per_page=50`])
  return raw.map(toMilestone)
}

export async function createSprint(run: Run, repo: RepoRef, a: { title: string; dueOn?: string }): Promise<Milestone> {
  const args = ['api', `repos/${slug(repo)}/milestones`, '-f', `title=${a.title}`]
  if (a.dueOn) args.push('-f', `due_on=${a.dueOn}T23:59:59Z`)
  return toMilestone(await ghJson<RawMilestone>(run, args))
}

export async function createJournal(run: Run, repo: RepoRef, set: LabelSet): Promise<{ number: number; url: string; pinned: boolean }> {
  await ensureLabels(run, repo, set, ['journal'])
  const out = await gh(run, ['issue', 'create', '-R', slug(repo), '--title', set.journalTitle, '--body', journalTemplate(set.lang), '--label', 'journal'])
  const { number, url } = parseIssueUrl(out)
  let pinned = false
  try {
    const { id } = await ghJson<{ id: string }>(run, ['issue', 'view', String(number), '-R', slug(repo), '--json', 'id'])
    await ghGraphql(run, 'mutation($id: ID!) { pinIssue(input: {issueId: $id}) { issue { number } } }', { id })
    pinned = true
  } catch {
    // Épinglage impossible (ex. 3 tickets déjà épinglés) : le journal existe quand même.
  }
  return { number, url, pinned }
}

export async function findJournal(run: Run, repo: RepoRef): Promise<{ number: number; url: string } | null> {
  const l = await ghJson<Array<{ number: number; url: string }>>(run, ['issue', 'list', '-R', slug(repo), '--label', 'journal', '--state', 'open', '--json', 'number,url', '--limit', '1'])
  return l[0] ?? null
}

export async function ensureConvention(run: Run, repo: RepoRef, set: LabelSet): Promise<{ journalCreated: boolean }> {
  await ensureLabels(run, repo, set, standardLabels(set).map((l) => l.name))
  if (await findJournal(run, repo)) return { journalCreated: false }
  await createJournal(run, repo, set)
  return { journalCreated: true }
}

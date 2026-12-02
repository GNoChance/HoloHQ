import type { Idea, IssueRef, Milestone, ProjectDetail, RepoRef } from '../../shared/types.js'
import { classifyIdea } from '../../shared/ideas.js'
import { pickCurrentSprint } from '../domain/sprint.js'
import { parseJournalComment } from '../domain/journal.js'
import type { Run } from '../exec.js'
import { ghGraphql } from './gh.js'

const ISSUE = 'number title url state labels(first: 20) { nodes { name } } milestone { number }'

const QUERY = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) {
  milestones(states: OPEN, first: 20) { nodes { number title dueOn createdAt open: issues(states: OPEN) { totalCount } closed: issues(states: CLOSED) { totalCount } } }
  ideas: issues(states: OPEN, labels: ["idée", "idea"], first: 100) { nodes { ${ISSUE} } }
  bugs: issues(states: OPEN, labels: ["bug"]) { totalCount }
  pullRequests(states: OPEN) { totalCount }
  journal: issues(states: OPEN, labels: ["journal"], first: 1) { nodes { number url comments(last: 1) { nodes { body url } } } }
  label(name: "journal") { name }
} }`

const SPRINT_QUERY = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) {
  milestone(number: $number) { issues(first: 50, orderBy: {field: CREATED_AT, direction: ASC}) { nodes { ${ISSUE} } } }
} }`

interface RawIssue {
  number: number
  title: string
  url: string
  state: 'OPEN' | 'CLOSED'
  labels: { nodes: Array<{ name: string }> }
  milestone: { number: number } | null
}
interface Data {
  repository: {
    milestones: { nodes: Array<{ number: number; title: string; dueOn: string | null; createdAt: string; open: { totalCount: number }; closed: { totalCount: number } }> }
    ideas: { nodes: RawIssue[] }
    bugs: { totalCount: number }
    pullRequests: { totalCount: number }
    journal: { nodes: Array<{ number: number; url: string; comments: { nodes: Array<{ body: string; url: string }> } }> }
    label: { name: string } | null
  } | null
}
interface SprintData {
  repository: { milestone: { issues: { nodes: RawIssue[] } } | null } | null
}

const toIssue = (n: RawIssue): IssueRef => ({
  number: n.number,
  title: n.title,
  url: n.url,
  state: n.state,
  labels: n.labels.nodes.map((l) => l.name),
  milestone: n.milestone?.number ?? null,
})

export async function fetchProjectDetail(run: Run, repo: RepoRef): Promise<ProjectDetail> {
  const vars = { owner: repo.owner, name: repo.name }
  const data = await ghGraphql<Data>(run, QUERY, vars)
  const r = data.repository
  if (!r) return { sprint: null, ideas: [], openBugs: 0, openPrs: 0, journal: null, hasConvention: false }
  const milestones: Milestone[] = r.milestones.nodes.map((m) => ({
    number: m.number,
    title: m.title,
    dueOn: m.dueOn,
    createdAt: m.createdAt,
    open: m.open.totalCount,
    closed: m.closed.totalCount,
  }))
  const picked = pickCurrentSprint(milestones)
  let sprint: ProjectDetail['sprint'] = null
  if (picked) {
    const s = await ghGraphql<SprintData>(run, SPRINT_QUERY, { ...vars, number: picked.number })
    sprint = { ...picked, issues: (s.repository?.milestone?.issues.nodes ?? []).map(toIssue) }
  }
  const ideas: Idea[] = r.ideas.nodes.map((n) => classifyIdea(toIssue(n)))
  const j = r.journal.nodes[0]
  const lastComment = j?.comments.nodes[0]
  return {
    sprint,
    ideas,
    openBugs: r.bugs.totalCount,
    openPrs: r.pullRequests.totalCount,
    journal: j ? { number: j.number, url: j.url, last: lastComment ? parseJournalComment(lastComment.body, lastComment.url) : null } : null,
    hasConvention: r.label !== null,
  }
}

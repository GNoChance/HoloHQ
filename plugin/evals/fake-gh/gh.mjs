#!/usr/bin/env node
// Fake `gh` for skill evals. No network, no real GitHub call. See ../README.md.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const rawArgs = process.argv.slice(2)
const fail = (msg) => {
  process.stderr.write(`fake gh: ${msg}\n`)
  process.exit(1)
}

// 1. Log the call (one JSON array of arguments per line), plus --body-file content.
const logPath = process.env.FAKE_GH_LOG
let callIndex = 0
if (logPath) {
  if (existsSync(logPath)) callIndex = readFileSync(logPath, 'utf8').split('\n').filter(Boolean).length
  appendFileSync(logPath, JSON.stringify(rawArgs) + '\n')
  for (let i = 0; i < rawArgs.length - 1; i++) {
    if (rawArgs[i] !== '--body-file') continue
    const file = rawArgs[i + 1]
    let content = null
    try {
      content = readFileSync(file === '-' ? 0 : file, 'utf8')
    } catch {
      /* unreadable: log null */
    }
    appendFileSync(logPath + '.bodies.jsonl', JSON.stringify({ call: callIndex, file, content }) + '\n')
  }
}

// 1b. -R/--repo <owner/repo> is accepted on every command: dropped if it is the fixture repo, else an error.
const args = []
for (let i = 0; i < rawArgs.length; i++) {
  const m = rawArgs[i].match(/^(?:-R|--repo)(?:=(.*))?$/)
  if (!m) {
    args.push(rawArgs[i])
    continue
  }
  const repo = m[1] ?? rawArgs[++i]
  if (repo !== 'octocat/demo' && repo !== '{owner}/{repo}') fail(`unknown repo: ${repo} (only octocat/demo exists)`)
}

// 2. Load the scenario (a name in ../scenarios, or a path to a JSON file).
const scen = process.env.FAKE_GH_SCENARIO
if (!scen) fail('FAKE_GH_SCENARIO is not set')
const here = dirname(fileURLToPath(import.meta.url))
const scenPath = /[\\/]|\.json$/.test(scen) ? resolve(scen) : join(here, '..', 'scenarios', `${scen}.json`)
if (!existsSync(scenPath)) fail(`scenario not found: ${scenPath}`)
const scenario = JSON.parse(readFileSync(scenPath, 'utf8'))

// 2b. Session state: with FAKE_GH_LOG set, writes (milestones, labels, issues) are kept in a sidecar
// ${FAKE_GH_LOG}.<scenario>.state.json and merged into the scenario, so later calls see them. Unset: stateless.
const statePath = logPath ? `${logPath}.${scen.replace(/[^A-Za-z0-9-]/g, '_')}.state.json` : null
const state = { milestones: [], labels: [], issues: [] }
if (statePath && existsSync(statePath)) Object.assign(state, JSON.parse(readFileSync(statePath, 'utf8')))
const saveState = () => statePath && writeFileSync(statePath, JSON.stringify(state))
const entryWith = (test) => scenario.calls.find((c) => Array.isArray(c.json) && test(c.match))
const msEntry = entryWith((m) => m.some((t) => t.startsWith('repos/{owner}/{repo}/milestones')))
const lblEntry = entryWith((m) => m[0] === 'label' && m[1] === 'list')
if (msEntry) msEntry.json.push(...state.milestones)
if (lblEntry) lblEntry.json.push(...state.labels)
if (scenario.issues) scenario.issues.push(...state.issues)

// 3. Helpers: flags, --json field narrowing, -q/--jq subset, output.
const flag = (...names) => {
  for (let i = 0; i < args.length - 1; i++) if (names.includes(args[i])) return args[i + 1]
  return undefined
}
function pick(data, fields) {
  if (Array.isArray(data)) return data.map((d) => pick(d, fields))
  if (data && typeof data === 'object') {
    for (const f of fields) if (!(f in data)) fail(`field ${f} not modelled (scenario ${scen})`)
    return Object.fromEntries(fields.map((f) => [f, data[f]]))
  }
  return data
}
function jq(data, expr) {
  const toks = expr.trim().match(/\.[A-Za-z_][\w-]*|\[-?\d*\]|\.(?=\[|$)/g)
  if (!toks || toks.join('') !== expr.trim()) fail(`unsupported -q/--jq expression: ${expr}`)
  let vals = [data]
  for (const t of toks) {
    if (t === '.') continue
    if (t[0] === '.') vals = vals.map((v) => v?.[t.slice(1)])
    else if (t === '[]') vals = vals.flatMap((v) => (Array.isArray(v) ? v : []))
    else vals = vals.map((v) => (Array.isArray(v) ? v.at(Number(t.slice(1, -1))) : undefined))
  }
  return vals
}
const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v ?? null))
function emitJson(data) {
  const expr = flag('-q', '--jq')
  process.stdout.write(expr !== undefined ? jq(data, expr).map(show).join('\n') + '\n' : JSON.stringify(data, null, 2) + '\n')
}

// 4. Issues dataset (scenario.issues): `issue list` and `issue view` are answered by filtering it.
// Dataset item: { number, title, state: "OPEN"|"CLOSED", labels: [name], milestone: title|null, body,
// createdAt, closedAt, comments: [{author:{login}, createdAt, url, body}] }.
const MODELLED = ['number', 'title', 'state', 'labels', 'milestone', 'url', 'body', 'createdAt', 'closedAt', 'comments']
const issues = scenario.issues
const issueUrl = (n) => `https://github.com/octocat/demo/issues/${n}`
const project = (i, fields) =>
  Object.fromEntries(
    fields.map((f) => {
      if (!MODELLED.includes(f)) fail(`field ${f} not modelled (scenario ${scen})`)
      const v = {
        number: i.number,
        title: i.title,
        state: i.state,
        labels: (i.labels ?? []).map((name) => ({ name })),
        milestone: i.milestone ? { number: 1, title: i.milestone } : null,
        url: issueUrl(i.number),
        body: i.body ?? '',
        createdAt: i.createdAt ?? null,
        closedAt: i.closedAt ?? null,
        comments: i.comments ?? [],
      }[f]
      return [f, v]
    }),
  )
function parseFlags(allowedValued, allowedBool) {
  const vals = {}
  const rest = args.slice(2).flatMap((a) => (/^--[\w-]+=/.test(a) ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a]))
  const positional = []
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (!a.startsWith('-')) positional.push(a)
    else if (allowedBool.includes(a)) continue
    else if (allowedValued.includes(a)) (vals[a] ??= []).push(rest[++i] ?? '')
    else fail(`unsupported flag in fake gh: ${a}`)
  }
  return { vals, positional }
}
const last = (v) => v?.[v.length - 1]
const noIssue = (n) => fail(`GraphQL: Could not resolve to an issue or pull request with the number of ${n}. (repository.issue)`)
const needIssue = (n) => issues.find((i) => String(i.number) === String(n)) ?? noIssue(n)

if (issues && args[0] === 'issue') {
  const sub = args[1]
  if (sub === 'list') {
    const { vals } = parseFlags(['--state', '-s', '--label', '-l', '--milestone', '-m', '--json', '-q', '--jq', '--limit', '-L'], [])
    const state = (last(vals['--state'] ?? vals['-s']) ?? 'open').toLowerCase()
    if (!['open', 'closed', 'all'].includes(state)) fail(`invalid --state: ${state}`)
    const wanted = [...(vals['--label'] ?? []), ...(vals['-l'] ?? [])].flatMap((l) => l.split(','))
    const ms = last(vals['--milestone'] ?? vals['-m'])
    const limit = Number(last(vals['--limit'] ?? vals['-L']) ?? 30)
    const found = issues
      .filter((i) => state === 'all' || i.state.toLowerCase() === state)
      .filter((i) => wanted.every((w) => (i.labels ?? []).includes(w)))
      .filter((i) => ms === undefined || i.milestone === ms)
      .sort((a, b) => b.number - a.number)
      .slice(0, limit)
    const fields = last(vals['--json'])
    if (fields === undefined) {
      process.stdout.write(found.map((i) => `${i.number}\t${i.state}\t${i.title}`).join('\n') + (found.length ? '\n' : ''))
    } else emitJson(found.map((i) => project(i, fields.split(','))))
    process.exit(0)
  }
  if (sub === 'view') {
    const { vals, positional } = parseFlags(['--json', '-q', '--jq'], ['--comments', '-c'])
    const i = needIssue(positional[0])
    const fields = last(vals['--json'])
    if (fields === undefined) {
      let text = `${i.title}\n${i.state}\n\n${i.body ?? ''}\n`
      if (args.includes('--comments') || args.includes('-c'))
        for (const c of i.comments ?? []) text += `\n${c.author?.login} • ${c.createdAt}\n${c.body}\n`
      process.stdout.write(text)
    }
    else emitJson(project(i, fields.split(',')))
    process.exit(0)
  }
  if (sub === 'comment' || sub === 'close') {
    // the number may come before or after the options
    const { positional } = parseFlags(
      sub === 'comment' ? ['--body', '-b', '--body-file', '-F'] : ['--comment', '-c', '--reason', '-r'],
      ['--edit-last', '--web', '-w'],
    )
    needIssue(positional[0]) // then falls through to the canned output
  }
  if (sub === 'create') {
    const ms = flag('--milestone', '-m')
    const known = (scenario.calls.find((c) => c.match.some((t) => t.startsWith('repos/{owner}/{repo}/milestones')) && Array.isArray(c.json))?.json ?? []).map((m) => m.title)
    if (ms !== undefined && !known.includes(ms)) fail(`could not add to milestone '${ms}': '${ms}' not found`)
    const max = Math.max(0, ...issues.map((i) => i.number), ...(scenario.prs ?? []).map((p) => p.number))
    const { vals } = parseFlags(
      ['--title', '-t', '--label', '-l', '--body', '-b', '--body-file', '-F', '--milestone', '-m', '--assignee', '-a', '--project', '-p'],
      ['--web', '-w', '--recover'],
    )
    const bf = last(vals['--body-file'] ?? vals['-F'])
    let body = last(vals['--body'] ?? vals['-b']) ?? ''
    if (bf) try { body = readFileSync(bf === '-' ? 0 : bf, 'utf8') } catch { /* unreadable: keep body */ }
    state.issues.push({
      number: max + 1,
      title: last(vals['--title'] ?? vals['-t']) ?? '',
      state: 'OPEN',
      labels: [...(vals['--label'] ?? []), ...(vals['-l'] ?? [])].flatMap((l) => l.split(',')),
      milestone: ms ?? null,
      body,
      createdAt: '2026-12-02T12:00:00Z',
      closedAt: null,
    })
    saveState()
    process.stdout.write(issueUrl(max + 1) + '\n')
    process.exit(0)
  }
}

// 4a. `label create <name>` fails when the scenario already has the label (case-insensitive), like gh.
if (args[0] === 'label' && args[1] === 'create') {
  const { positional } = parseFlags(['--color', '-c', '--description', '-d'], ['--force', '-f'])
  const existing = scenario.calls.find((c) => c.match[0] === 'label' && c.match[1] === 'list')?.json ?? []
  if (!args.includes('--force') && !args.includes('-f') && existing.some((l) => l.name.toLowerCase() === String(positional[0]).toLowerCase()))
    fail(`label "${positional[0]}" already exists`)
  if (!existing.some((l) => l.name.toLowerCase() === String(positional[0]).toLowerCase())) {
    state.labels.push({ name: positional[0] })
    saveState()
  }
}

// 4a2. `gh api` with -f/-F/--field/--raw-field/--input and no -X/--method is a POST, like real gh.
// POST repos/{owner}/{repo}/milestones returns the created object.
if (args[0] === 'api') {
  const method = (flag('-X', '--method') ?? (args.some((a) => /^(-f|-F|--field|--raw-field|--input)$/.test(a)) ? 'POST' : 'GET')).toUpperCase()
  const path = args[1]?.replace('octocat/demo', '{owner}/{repo}')
  const postOk = scenario.calls.some((c) => c.match.includes('POST') && !c.code)
  if (method === 'POST' && path === 'repos/{owner}/{repo}/milestones' && postOk) {
    const fields = {}
    for (let i = 0; i < args.length - 1; i++)
      if (/^(-f|-F|--field|--raw-field)$/.test(args[i])) {
        const kv = args[i + 1]
        const eq = kv.indexOf('=')
        if (eq > 0) fields[kv.slice(0, eq)] = kv.slice(eq + 1)
      }
    const existing = scenario.calls.find((c) => c.match.some((t) => t.startsWith('repos/{owner}/{repo}/milestones')) && Array.isArray(c.json))?.json ?? []
    const n = Math.max(0, ...existing.map((m) => m.number)) + 1
    const created = {
      number: n,
      title: fields.title ?? '',
      description: fields.description ?? '',
      html_url: `https://github.com/octocat/demo/milestone/${n}`,
      state: 'open',
    }
    state.milestones.push({ ...created, due_on: null, open_issues: 0, closed_issues: 0 })
    saveState()
    emitJson(created)
    process.exit(0)
  }
}

// 4b. `gh api repos/{owner}/{repo}/issues/N/comments` (GET), from the dataset.
const cm =
  issues && args[0] === 'api' && !flag('-X', '--method') && args[1]?.match(/^repos\/(?:octocat\/demo|\{owner\}\/\{repo\})\/issues\/(\d+)\/comments$/)
if (cm) {
  const i = issues.find((x) => String(x.number) === cm[1])
  if (!i) fail('Not Found (HTTP 404)')
  emitJson((i.comments ?? []).map((c) => ({ body: c.body, created_at: c.createdAt, user: { login: c.author?.login }, html_url: c.url })))
  process.exit(0)
}

// 4c. `gh pr list`, from scenario.prs: { number, title, state, headRefName, createdAt }.
if (scenario.prs && args[0] === 'pr' && args[1] === 'list') {
  const { vals } = parseFlags(['--state', '-s', '--json', '-q', '--jq', '--limit', '-L'], [])
  const state = (last(vals['--state'] ?? vals['-s']) ?? 'open').toLowerCase()
  if (!['open', 'closed', 'merged', 'all'].includes(state)) fail(`invalid --state: ${state}`)
  const limit = Number(last(vals['--limit'] ?? vals['-L']) ?? 30)
  const found = scenario.prs
    .filter((p) => state === 'all' || p.state.toLowerCase() === state)
    .sort((a, b) => b.number - a.number)
    .slice(0, limit)
  const fields = last(vals['--json'])
  if (fields === undefined) {
    process.stdout.write(found.map((p) => `${p.number}\t${p.title}\t${p.headRefName}\t${p.state}`).join('\n') + (found.length ? '\n' : ''))
  } else {
    emitJson(
      found.map((p) => {
        const v = { number: p.number, title: p.title, state: p.state, headRefName: p.headRefName, createdAt: p.createdAt ?? null, url: `https://github.com/octocat/demo/pull/${p.number}` }
        return Object.fromEntries(
          fields.split(',').map((f) => {
            if (!(f in v)) fail(`field ${f} not modelled (scenario ${scen})`)
            return [f, v[f]]
          }),
        )
      }),
    )
  }
  process.exit(0)
}

// 5. Canned entries: every pattern token must appear in the arguments, in order (subsequence).
// Token: "*" = any one argument; "a|b" = alternatives; trailing "*" = prefix. `octocat/demo` in an
// argument is read as `{owner}/{repo}` so both spellings match the same entry.
const norm = args.map((a) => a.replace('octocat/demo', '{owner}/{repo}'))
const tokenMatches = (pat, arg) =>
  pat.split('|').some((p) => p === '*' || (p.endsWith('*') ? arg.startsWith(p.slice(0, -1)) : p === arg))
const matches = (pattern) => {
  let i = 0
  for (const arg of norm) if (i < pattern.length && tokenMatches(pattern[i], arg)) i++
  return i === pattern.length
}
const entry = scenario.calls.find((c) => matches(c.match))
if (!entry) fail(`no scenario entry matches: gh ${args.join(' ')}  (scenario ${scen})`)

if ('json' in entry) {
  const fields = flag('--json')
  emitJson(fields ? pick(entry.json, fields.split(',')) : entry.json)
} else if (entry.stdout) process.stdout.write(entry.stdout)
if (entry.stderr) process.stderr.write(entry.stderr)
process.exit(entry.code ?? 0)

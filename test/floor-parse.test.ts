import { describe, expect, it } from 'vitest'
import {
  ACTION_MAX, VISIBLE_MS, WAITING_MS, WORKING_MS, actionOf, isInteractive, parseTail, sessionState, type TailSummary,
} from '../server/claude/floor.js'

const T0 = Date.parse('2026-12-03T10:00:00.000Z')
const ts = (min: number) => new Date(T0 + min * 60_000).toISOString()
const j = (o: unknown) => JSON.stringify(o)

const user = (min: number, text: unknown, extra: Record<string, unknown> = {}) =>
  j({ type: 'user', timestamp: ts(min), message: { role: 'user', content: text }, ...extra })
const toolResult = (min: number) =>
  j({ type: 'user', timestamp: ts(min), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] } })
const assistant = (min: number, stop: string | null, blocks: unknown[] = [{ type: 'text', text: 'hi' }], extra: Record<string, unknown> = {}) =>
  j({ type: 'assistant', timestamp: ts(min), message: { role: 'assistant', stop_reason: stop, content: blocks }, ...extra })
const toolUse = (name: string, input: Record<string, unknown>) => ({ type: 'tool_use', id: 'u', name, input })
const turnDuration = (min: number) => j({ type: 'system', subtype: 'turn_duration', timestamp: ts(min), durationMs: 5 })
const noise = (min: number) => [
  j({ type: 'cost-state', timestamp: ts(min) }),
  j({ type: 'data-flow-records', timestamp: ts(min) }),
  j({ type: 'queue-operation', timestamp: ts(min) }),
]
const parse = (lines: string[], cutAtStart = false) => parseTail(lines.join('\n') + '\n', { cutAtStart })

describe('parseTail', () => {
  it('noise records are ignored', () => {
    const s = parse([user(0, 'go'), assistant(1, 'end_turn'), ...noise(5)])
    expect(s.turn).toEqual({ open: false, startedAt: ts(0), at: ts(1) })
  })

  it('open turn: tool_use then tool_result', () => {
    const s = parse([
      user(0, 'run it'),
      assistant(1, 'tool_use', [toolUse('Bash', { command: 'ls', description: 'List' })]),
      toolResult(2),
    ])
    expect(s.turn?.open).toBe(true)
    expect(s.turn?.startedAt).toBe(ts(0))
    expect(s.turn?.at).toBe(ts(2))
    expect(s.action).toEqual({ verb: 'run', target: 'List' })
  })

  it('a closed turn has no action', () => {
    const s = parse([user(0, 'x'), assistant(1, 'tool_use', [toolUse('Read', { file_path: 'a.ts' })]), toolResult(2), assistant(3, 'end_turn')])
    expect(s.action).toBeNull()
  })

  it('turn_duration closes the turn', () => {
    const s = parse([user(0, 'x'), assistant(1, 'tool_use', [toolUse('Read', {})]), turnDuration(2)])
    expect(s.turn).toEqual({ open: false, startedAt: ts(0), at: ts(2) })
  })

  it('interrupted request closes the turn', () => {
    const s = parse([user(0, 'x'), assistant(1, 'tool_use', [toolUse('Bash', {})]), user(2, [{ type: 'text', text: '[Request interrupted by user]' }])])
    expect(s.turn?.open).toBe(false)
    expect(s.turn?.at).toBe(ts(2))
  })

  it('meta user lines do not count', () => {
    const s = parse([user(0, 'x'), assistant(1, 'end_turn'), user(5, 'caveat', { isMeta: true })])
    expect(s.turn).toEqual({ open: false, startedAt: ts(0), at: ts(1) })
  })

  it('cut lines', () => {
    const lines = [assistant(0, 'end_turn'), user(1, 'go'), assistant(2, 'tool_use', [toolUse('Bash', {})])]
    const full = lines.join('\n') + '\n' + '{"type":"assistant","timestamp":"2026-12'
    expect(() => parseTail(full, { cutAtStart: true })).not.toThrow()
    const s = parseTail(full, { cutAtStart: true })
    expect(s.turn).toEqual({ open: true, startedAt: ts(1), at: ts(2) })
    // Sans la coupe, la première ligne compte.
    expect(parseTail(full, { cutAtStart: false }).turn?.at).toBe(ts(2))
    expect(parseTail(lines[0] + '\n' + lines[1] + '\n', { cutAtStart: true }).turn).toEqual({ open: true, startedAt: ts(1), at: ts(1) })
    expect(parseTail('garbage', { cutAtStart: true }).turn).toBeNull()
  })

  it('title order', () => {
    const lp = j({ type: 'last-prompt', lastPrompt: 'prompt' })
    const ai = j({ type: 'ai-title', aiTitle: 'AI' })
    const cu = j({ type: 'custom-title', customTitle: 'Custom' })
    expect(parse([lp]).title).toBe('prompt')
    expect(parse([lp, ai]).title).toBe('AI')
    expect(parse([cu, ai, lp]).title).toBe('Custom')
    const long = j({ type: 'custom-title', customTitle: 'line one\nline two  ' + 'x'.repeat(300) })
    const t = parse([long]).title!
    expect(t).not.toMatch(/\n/)
    expect(t.startsWith('line one line two ')).toBe(true)
    expect([...t].length).toBeLessThanOrEqual(140)
  })

  it('paths: one entry per tool use, shell commands and agent prompts included', () => {
    const s = parse([
      user(0, 'x'),
      assistant(1, 'tool_use', [toolUse('Bash', { command: 'git -C /work/demo diff /work/demo/a.ts' })]),
      assistant(2, 'tool_use', [toolUse('Bash', { command: 'npm test' })]),
      assistant(3, 'tool_use', [toolUse('Agent', { description: 'Review', prompt: 'Work from /work/other.' })]),
    ])
    expect(s.paths).toEqual([['/work/other'], ['/work/demo', '/work/demo/a.ts']])
  })

  it('a synthetic API-error reply closes the turn', () => {
    const error = (extra: Record<string, unknown>, model: string) =>
      j({ type: 'assistant', timestamp: ts(1), message: { role: 'assistant', model, stop_reason: 'stop_sequence', content: [{ type: 'text', text: 'API Error' }] }, ...extra })
    for (const line of [error({ isApiErrorMessage: true }, 'm'), error({}, '<synthetic>')]) {
      expect(parse([user(0, 'x'), line]).turn).toEqual({ open: false, startedAt: ts(0), at: ts(1) })
    }
    expect(parse([user(0, 'x'), error({}, 'm')]).turn?.open).toBe(true)
  })

  it('a question or a plan without its answer yet is pending', () => {
    const ask = (name: string, id: string) => ({ type: 'tool_use', id, name, input: {} })
    const answer = (min: number, id: string) => j({ type: 'user', timestamp: ts(min), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } })
    for (const name of ['AskUserQuestion', 'ExitPlanMode']) {
      const open = [user(0, 'x'), assistant(1, 'tool_use', [ask(name, 'q')])]
      expect(parse(open).asking, name).toBe(ts(1))
      // Le résultat d'un autre outil n'y répond pas ; le sien, si.
      expect(parse([...open, answer(2, 'other')]).asking, name).toBe(ts(1))
      expect(parse([...open, answer(2, 'q')]).asking, name).toBeNull()
      expect(parse([...open, turnDuration(2)]).asking, name).toBeNull()
      expect(parse([...open, user(3, 'never mind')]).asking, name).toBeNull()
      // Une notification injectée par Claude Code n'est pas une réponse.
      expect(parse([...open, user(3, '<task-notification>done</task-notification>')]).asking, name).toBe(ts(1))
    }
    expect(parse([user(0, 'x'), assistant(1, 'tool_use', [ask('Bash', 'b')])]).asking).toBeNull()
  })

  it('a reply after a closed turn opens a new one, from its own time', () => {
    const s = parse([user(0, 'x'), assistant(1, 'end_turn'), assistant(5, 'tool_use', [toolUse('Bash', {})]), toolResult(6)])
    expect(s.turn).toEqual({ open: true, startedAt: ts(5), at: ts(6) })
  })

  it('entrypoint and cwd come from the latest record carrying them', () => {
    const s = parse([
      assistant(0, 'end_turn', undefined, { cwd: 'C:\\a', entrypoint: 'cli' }),
      assistant(1, 'end_turn', undefined, { cwd: 'C:\\b', entrypoint: 'sdk-ts' }),
      assistant(2, 'end_turn'),
    ])
    expect(s.cwd).toBe('C:\\b')
    expect(s.entrypoint).toBe('sdk-ts')
    expect(parse([user(0, 'x')]).cwd).toBeNull()
  })

  it('paths newest first, max 20', () => {
    const lines = [user(0, 'x')]
    for (let i = 0; i < 25; i++) lines.push(assistant(i + 1, 'tool_use', [toolUse('Edit', { file_path: `f${i}.ts` })]))
    const s = parse(lines)
    expect(s.paths).toHaveLength(20)
    expect(s.paths[0]).toEqual(['f24.ts'])
    expect(s.paths[19]).toEqual(['f5.ts'])
    const k = parse([assistant(0, 'tool_use', [toolUse('Grep', { path: 'dir' }), toolUse('NotebookEdit', { notebook_path: 'n.ipynb' })])])
    expect(k.paths).toEqual([['n.ipynb'], ['dir']])
  })
})

describe('actionOf', () => {
  const a = (name: string, input: Record<string, unknown> = {}) => actionOf({ name, input })
  it('table', () => {
    expect(a('Edit', { file_path: 'C:\\a\\b\\history.ts' })).toEqual({ verb: 'edit', target: 'history.ts' })
    expect(a('Write', { file_path: '/a/b/c.md' })).toEqual({ verb: 'edit', target: 'c.md' })
    expect(a('MultiEdit', { file_path: 'x.ts' })).toEqual({ verb: 'edit', target: 'x.ts' })
    expect(a('NotebookEdit', { notebook_path: 'C:\\n\\nb.ipynb' })).toEqual({ verb: 'edit', target: 'nb.ipynb' })
    expect(a('Read', { file_path: '/a/b/r.ts' })).toEqual({ verb: 'read', target: 'r.ts' })
    expect(a('Bash', { command: 'rm -rf /', description: 'Clean up' })).toEqual({ verb: 'run', target: 'Clean up' })
    expect(a('Bash', { command: 'ls' })).toEqual({ verb: 'run', target: null })
    expect(a('PowerShell', { command: 'ls', description: 42 })).toEqual({ verb: 'run', target: null })
    expect(a('Grep', { pattern: 'foo' })).toEqual({ verb: 'search', target: 'foo' })
    expect(a('Glob', { pattern: '**/*.ts' })).toEqual({ verb: 'search', target: '**/*.ts' })
    expect(a('Agent', { description: 'Review code' })).toEqual({ verb: 'delegate', target: 'Review code' })
    expect(a('Task', { description: 'Explore' })).toEqual({ verb: 'delegate', target: 'Explore' })
    expect(a('WebFetch', { url: 'https://example.com/a/b?q=1' })).toEqual({ verb: 'web', target: 'example.com' })
    expect(a('WebSearch', { query: 'vitest docs' })).toEqual({ verb: 'web', target: 'vitest docs' })
    expect(a('TodoWrite')).toEqual({ verb: 'other', target: 'TodoWrite' })
    expect(a('mcp__a__b')).toEqual({ verb: 'other', target: 'b' })
  })
  it('truncates the target to 40 characters with an ellipsis', () => {
    const r = a('Grep', { pattern: 'x'.repeat(60) })
    expect(ACTION_MAX).toBe(40)
    expect([...r.target!]).toHaveLength(40)
    expect(r.target!.endsWith('…')).toBe(true)
    expect(a('Grep', { pattern: 'y'.repeat(40) }).target).toBe('y'.repeat(40))
  })
})

describe('isInteractive', () => {
  it('is false only for sdk- entrypoints', () => {
    for (const e of ['cli', 'claude-vscode', null, 'inconnu']) expect(isInteractive(e)).toBe(true)
    for (const e of ['sdk-cli', 'sdk-ts']) expect(isInteractive(e)).toBe(false)
  })
})

describe('sessionState', () => {
  const NOW = new Date(T0 + 100 * 60_000)
  const at = (minAgo: number) => new Date(NOW.getTime() - minAgo * 60_000).toISOString()
  const sum = (open: boolean, minAgo: number, startedAt: string | null = null): TailSummary => ({
    turn: { open, startedAt, at: at(minAgo) }, asking: null, action: null, title: null, entrypoint: null, cwd: null, paths: [],
  })
  const st = (s: TailSummary, interactive = true) => sessionState(s, NOW, { interactive })

  it('thresholds', () => {
    expect(WORKING_MS).toBe(10 * 60_000)
    expect(WAITING_MS).toBe(15 * 60_000)
    expect(VISIBLE_MS).toBe(60 * 60_000)
    expect(st(sum(true, 9, at(30)))).toEqual({ state: 'working', since: at(30) })
    expect(st(sum(true, 9))).toEqual({ state: 'working', since: at(9) })
    expect(st(sum(true, 11))).toEqual({ state: 'resting', since: at(11) })
    expect(st(sum(false, 14))).toEqual({ state: 'waiting', since: at(14) })
    expect(st(sum(false, 16))).toEqual({ state: 'resting', since: at(16) })
    expect(st(sum(false, 61))).toBeNull()
    expect(st(sum(false, 2), false)).toEqual({ state: 'resting', since: at(2) })
    expect(st({ ...sum(false, 1), turn: null })).toBeNull()
  })

  it('a pending question waits for the user whatever its age, up to the visibility limit', () => {
    const asking = (minAgo: number): TailSummary => ({ ...sum(true, minAgo, at(90)), asking: at(minAgo) })
    for (const m of [1, 12, 59]) expect(st(asking(m)), `${m} min`).toEqual({ state: 'waiting', since: at(m) })
    expect(st(asking(61))).toBeNull()
    // Personne ne répond à une session pilotée par un SDK.
    expect(st(asking(1), false)?.state).toBe('working')
  })
})

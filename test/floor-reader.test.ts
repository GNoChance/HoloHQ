import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync, appendFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COLD_MS, TAIL_BYTES, WIDE_BYTES, createFloorReader } from '../server/claude/floor.js'
import { readRange, type ReadRange } from '../server/claude/history.js'

const NOW = Date.parse('2026-12-03T10:00:00.000Z')
const ago = (min: number) => new Date(NOW - min * 60_000)
const iso = (min: number) => ago(min).toISOString()
const j = (o: unknown) => JSON.stringify(o)
const SID = '11111111-1111-4111-8111-111111111111'
const SID2 = '22222222-2222-4222-8222-222222222222'

const userLine = (min: number, text = 'go') => j({ type: 'user', timestamp: iso(min), cwd: '/work/demo', message: { role: 'user', content: text } })
const closed = (min: number) => j({ type: 'assistant', timestamp: iso(min), message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] } })
const openTurn = (min: number) => j({ type: 'assistant', timestamp: iso(min), message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'u', name: 'Read', input: { file_path: '/work/demo/a.ts' } }] } })

let root: string
let spy: ReturnType<typeof vi.fn<ReadRange>>
const reader = () => createFloorReader({ root, now: () => new Date(NOW), read: spy })

function put(file: string, text: string, mtimeMin: number) {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text)
  utimesSync(file, ago(mtimeMin), ago(mtimeMin))
}
const session = (id: string, lines: string[], mtimeMin: number) => put(join(root, 'proj-a', `${id}.jsonl`), lines.join('\n') + '\n', mtimeMin)
const sub = (sid: string, id: string, lines: string[], mtimeMin: number, meta?: Record<string, unknown>) => {
  const dir = join(root, 'proj-a', sid, 'subagents')
  put(join(dir, `agent-${id}.jsonl`), lines.join('\n') + '\n', mtimeMin)
  if (meta) put(join(dir, `agent-${id}.meta.json`), j(meta), mtimeMin)
  utimesSync(dir, ago(mtimeMin), ago(mtimeMin))
}
const meta = (finished: boolean) => ({ agentType: 'general-purpose', description: 'Relire', model: 'opus', finished })

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'holohq-floor-'))
  spy = vi.fn<ReadRange>(readRange)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('createFloorReader', () => {
  it('missing root is an empty floor', async () => {
    root = join(root, 'nope')
    expect(await reader()()).toEqual({ readable: true, agents: [] })
  })

  it('old files are not read', async () => {
    session(SID, [userLine(70), closed(70)], 61)
    expect(await reader()()).toEqual({ readable: true, agents: [] })
    expect(spy).not.toHaveBeenCalled()
  })

  it('reads only the tail, once', async () => {
    const big = join(root, 'proj-a', `${SID}.jsonl`)
    const pad = j({ type: 'queue-operation', timestamp: iso(5), pad: 'x'.repeat(1000) })
    const lines = Array.from({ length: 1100 }, () => pad)
    lines.push(userLine(2), closed(1))
    put(big, lines.join('\n') + '\n', 1)
    const size = Buffer.byteLength(lines.join('\n') + '\n')
    expect(size).toBeGreaterThan(1_000_000)
    const r = reader()
    const first = await r()
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith(big, size - TAIL_BYTES, size)
    expect(first).toMatchObject({ readable: true, agents: [{ id: SID, kind: 'session', state: 'waiting' }] })
    await r()
    expect(spy).toHaveBeenCalledTimes(1)
    appendFileSync(big, userLine(0, 'again') + '\n')
    utimesSync(big, ago(0), ago(0))
    const third = await r()
    expect(spy).toHaveBeenCalledTimes(2)
    expect(third).toMatchObject({ agents: [{ state: 'working' }] })
  })

  it('subagent from meta', async () => {
    session(SID, [userLine(5), closed(4)], 4)
    sub(SID, 'a1', [userLine(2), openTurn(1)], 1, meta(false))
    const res = await reader()()
    expect(res.readable).toBe(true)
    if (!res.readable) return
    const child = res.agents.find(a => a.kind === 'subagent')
    expect(child).toMatchObject({
      id: 'agent-a1', parentId: SID, role: 'general-purpose', task: 'Relire', model: 'opus', state: 'working',
      title: null, cwd: '/work/demo', updatedAt: iso(1),
    })
    expect(child?.action).toMatchObject({ verb: 'read', target: 'a.ts' })
  })

  it('subagent without meta has null role, task and model', async () => {
    session(SID, [userLine(5), closed(4)], 4)
    sub(SID, 'a1', [userLine(2), openTurn(1)], 1)
    const res = await reader()()
    const child = res.readable ? res.agents.find(a => a.kind === 'subagent') : undefined
    expect(child).toMatchObject({ role: null, task: null, model: null })
  })

  it('finished subagent is hidden', async () => {
    session(SID, [userLine(5), closed(4)], 4)
    sub(SID, 'a1', [userLine(2), openTurn(1)], 1, meta(true))
    const res = await reader()()
    expect(res.readable && res.agents.map(a => a.id)).toEqual([SID])
  })

  it('parent with working child', async () => {
    session(SID, [userLine(5), closed(1)], 1)
    sub(SID, 'a1', [userLine(3), openTurn(1)], 1, meta(false))
    const res = await reader()()
    const parent = res.readable ? res.agents.find(a => a.id === SID) : undefined
    // Elle travaille sans interruption depuis le début de son tour.
    expect(parent).toMatchObject({ state: 'working', action: { verb: 'delegate', target: 'Relire' }, since: iso(5) })
  })

  it('parent past 60 min kept while a child works', async () => {
    session(SID, [userLine(75), closed(70)], 70)
    sub(SID, 'a1', [userLine(3), openTurn(1)], 1, meta(false))
    const res = await reader()()
    expect(res.readable && res.agents.map(a => [a.id, a.state])).toEqual(
      expect.arrayContaining([[SID, 'working'], ['agent-a1', 'working']]),
    )
    expect(res.readable && res.agents).toHaveLength(2)
  })

  it('child still writing is found though the subagents folder is old', async () => {
    session(SID, [userLine(5), closed(2)], 2)
    sub(SID, 'x', [userLine(3), openTurn(1)], 1, meta(false))
    const dir = join(root, 'proj-a', SID, 'subagents')
    utimesSync(dir, ago(70), ago(70))
    const res = await reader()()
    expect(res.readable && res.agents.map(a => a.id).sort()).toEqual([SID, 'agent-x'].sort())
    const parent = res.readable ? res.agents.find(a => a.id === SID) : undefined
    expect(parent).toMatchObject({ state: 'working', action: { verb: 'delegate' } })
  })

  it('stale session with only a resting child shows neither', async () => {
    session(SID, [userLine(75), closed(70)], 70)
    sub(SID, 'a1', [userLine(3), closed(1)], 1, meta(false))
    expect(await reader()()).toEqual({ readable: true, agents: [] })
  })

  it('subagent never waits', async () => {
    session(SID, [userLine(5), closed(4)], 4)
    sub(SID, 'a1', [userLine(3), closed(1)], 1, meta(false))
    const res = await reader()()
    const child = res.readable ? res.agents.find(a => a.kind === 'subagent') : undefined
    expect(child?.state).toBe('resting')
    expect(child?.action).toBeNull()
  })

  it('concurrent calls share one read', async () => {
    session(SID, [userLine(2), closed(1)], 1)
    const r = reader()
    const [a, b] = await Promise.all([r(), r()])
    expect(a).toEqual(b)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('non-UUID files and other folders ignored', async () => {
    put(join(root, 'proj-a', 'notes.jsonl'), userLine(1) + '\n', 1)
    put(join(root, 'proj-a', 'memory', `${SID2}.jsonl`), userLine(1) + '\n', 1)
    put(join(root, 'proj-a', SID, 'tool-results', 'x.jsonl'), userLine(1) + '\n', 1)
    put(join(root, 'proj-a', 'memory', 'x.jsonl'), userLine(1) + '\n', 1)
    expect(await reader()()).toEqual({ readable: true, agents: [] })
    expect(spy).not.toHaveBeenCalled()
  })

  it('unreadable root is not readable', async () => {
    writeFileSync(join(root, 'file'), 'x')
    root = join(root, 'file')
    expect(await reader()()).toEqual({ readable: false })
  })

  it('a pending question waits for the user, even while a subagent works', async () => {
    const ask = j({ type: 'assistant', timestamp: iso(40), message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'q', name: 'AskUserQuestion', input: {} }] } })
    session(SID, [userLine(45), ask], 40)
    sub(SID, 'a1', [userLine(3), openTurn(1)], 1, meta(false))
    const res = await reader()()
    const parent = res.readable ? res.agents.find(a => a.id === SID) : undefined
    expect(parent).toMatchObject({ state: 'waiting', since: iso(40), action: null })
  })

  describe('a finished subagent resumed by its session', () => {
    const late = (minutes: number) => {
      const dir = join(root, 'proj-a', SID, 'subagents')
      utimesSync(join(dir, 'agent-a1.meta.json'), ago(minutes), ago(minutes))
    }
    it('is alive again when its transcript was written well after its meta file', async () => {
      session(SID, [userLine(5), closed(4)], 4)
      sub(SID, 'a1', [userLine(9), openTurn(1)], 1, meta(true))
      late(8)
      const res = await reader()()
      expect(res.readable && res.agents.map(a => [a.id, a.state])).toEqual([[SID, 'working'], ['agent-a1', 'working']])
    })
    it('stays gone when only a few seconds, or ignored records, separate them', async () => {
      session(SID, [userLine(5), closed(4)], 4)
      sub(SID, 'a1', [userLine(9), closed(2)], 2, meta(true))
      late(2 + 5 / 60)
      expect((await reader()() as { agents: unknown[] }).agents).toHaveLength(1)
      // Des enregistrements ignorés arrivent bien après la fin : ils ne le réveillent pas.
      sub(SID, 'a1', [userLine(9), closed(8), j({ type: 'cost-state' })], 2, meta(true))
      late(8)
      expect((await reader()() as { agents: unknown[] }).agents).toHaveLength(1)
    })
  })

  describe('over time', () => {
    let clock: number
    const live = (extra: Partial<Parameters<typeof createFloorReader>[0]> = {}) => createFloorReader({ root, now: () => new Date(clock), read: spy, ...extra })
    const file = () => join(root, 'proj-a', `${SID}.jsonl`)
    const append = (lines: string[], at = clock) => {
      appendFileSync(file(), lines.join('\n') + '\n')
      utimesSync(file(), new Date(at), new Date(at))
    }
    const noise = (bytes: number) => Array.from({ length: Math.ceil(bytes / 50_000) }, () => j({ type: 'attachment', pad: 'x'.repeat(50_000) }))
    const agents = async (r: ReturnType<typeof createFloorReader>) => {
      const res = await r()
      if (!res.readable) throw new Error('unreadable')
      return res.agents
    }
    beforeEach(() => { clock = NOW })

    it('since does not move while a turn goes on, though its start left the tail', async () => {
      session(SID, [...noise(300_000), openTurn(1)], 1)
      const r = live()
      const first = (await agents(r))[0].since
      for (const min of [0.5, 0.2, 0]) {
        append([openTurn(min)])
        expect((await agents(r))[0]).toMatchObject({ state: 'working', since: first, updatedAt: iso(min) })
      }
    })

    it('a subagent whose start left the tail works since its file was created', async () => {
      session(SID, [userLine(5), closed(4)], 4)
      const path = join(root, 'proj-a', SID, 'subagents', 'agent-a1.jsonl')
      put(path, '', 0)
      const birth = statSync(path).birthtimeMs
      clock = birth + 5 * 60_000
      const at = new Date(birth + 4 * 60_000)
      writeFileSync(path, [...noise(300_000), j({ type: 'user', timestamp: at.toISOString(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x' }] } })].join('\n') + '\n')
      utimesSync(path, at, at)
      append([closed(4)])
      const child = (await agents(live())).find(a => a.kind === 'subagent')
      // Sans date de création (certains systèmes de fichiers) : sa dernière écriture.
      expect(child?.since).toBe(new Date(birth > 0 ? birth : at).toISOString())
    })

    it('a first prompt followed by more than a tail of ignored records is found, with one wider read', async () => {
      session(SID, [userLine(1), ...noise(400_000)], 0)
      const r = live()
      expect(await agents(r)).toMatchObject([{ id: SID, state: 'working', since: iso(1) }])
      const size = statSync(file()).size
      expect(spy.mock.calls.map(c => c[2] - c[1])).toEqual([TAIL_BYTES, Math.min(size, WIDE_BYTES)])
      // Les ajouts suivants ne relisent que la fin, et gardent ce qui est connu.
      append(noise(100_000))
      expect(await agents(r)).toMatchObject([{ id: SID, state: 'working', since: iso(1) }])
      expect(spy).toHaveBeenCalledTimes(3)
    })

    it('a jump larger than the tail is not taken for the previous state', async () => {
      session(SID, [userLine(9), openTurn(8)], 8)
      const r = live()
      expect((await agents(r))[0].state).toBe('working')
      append([closed(1), ...noise(400_000)])
      expect((await agents(r))[0].state).toBe('waiting')
    })

    it('a file that shrank is read afresh', async () => {
      session(SID, [userLine(9), openTurn(8), ...noise(100_000)], 8)
      const r = live()
      expect(await agents(r)).toHaveLength(1)
      session(SID, [j({ type: 'cost-state' })], 1)
      expect(await agents(r)).toEqual([])
    })

    it('a lone subagent past 60 min under a silent parent stays', async () => {
      session(SID, [userLine(5), openTurn(4)], 4)
      sub(SID, 'a1', [userLine(3), openTurn(0)], 0, meta(false))
      const dir = join(root, 'proj-a', SID, 'subagents')
      const r = live()
      expect(await agents(r)).toHaveLength(2)
      for (const min of [30, 70, 130]) {
        clock = NOW + min * 60_000
        const path = join(dir, 'agent-a1.jsonl')
        appendFileSync(path, j({ type: 'assistant', timestamp: new Date(clock).toISOString(), message: { stop_reason: 'tool_use', content: [] } }) + '\n')
        utimesSync(path, new Date(clock), new Date(clock))
        utimesSync(dir, ago(0), ago(0))
        expect((await agents(r)).map(a => a.state), `${min} min`).toEqual(['working', 'working'])
      }
    })

    it('a lone subagent past 60 min is found when the page opens, without reading old sessions', async () => {
      session(SID, [userLine(75), openTurn(70)], 70)
      sub(SID, 'a1', [userLine(70), openTurn(1)], 1, meta(false))
      const dir = join(root, 'proj-a', SID, 'subagents')
      utimesSync(dir, ago(70), ago(70))
      session(SID2, [userLine(95), closed(90)], 90)
      sub(SID2, 'b1', [userLine(95), closed(90)], 90, meta(false))
      const r = live()
      expect((await agents(r)).map(a => a.id)).toEqual([SID, 'agent-a1'])
      expect(spy).toHaveBeenCalledTimes(2)
    })

    it('finished subagents are not checked at every poll, and nothing is looked up in vain', async () => {
      const stats = vi.fn((p: string) => stat(p))
      session(SID, [userLine(5), closed(4)], 4)
      for (const id of ['a', 'b', 'c']) sub(SID, id, [userLine(3), closed(1)], 1, meta(true))
      mkdirSync(join(root, 'proj-a', SID2)) // un dossier de session sans transcription ni sous-agents
      const r = live({ stat: stats })
      await agents(r)
      stats.mockClear()
      clock += 3000
      await agents(r)
      // La session, et le dossier de sous-agents de l'autre.
      expect(stats.mock.calls.map(c => c[0])).toEqual([file(), join(root, 'proj-a', SID2, 'subagents')])
      clock += COLD_MS
      stats.mockClear()
      await agents(r)
      expect(stats.mock.calls.length).toBeGreaterThanOrEqual(5)
    })

    it('forgets what left the floor', async () => {
      session(SID, [userLine(5), closed(4)], 4)
      const r = live()
      await agents(r)
      expect(spy).toHaveBeenCalledTimes(1)
      clock = NOW + 3 * 3600_000
      expect(await agents(r)).toEqual([])
      // Revenue (horloge remise) : relue, car rien n'était resté en mémoire.
      clock = NOW
      expect(await agents(r)).toHaveLength(1)
      expect(spy).toHaveBeenCalledTimes(2)
    })
  })
})

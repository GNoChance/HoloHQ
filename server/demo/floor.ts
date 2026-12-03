import type { AgentAction, AgentState } from '../../shared/types.js'
import type { RawAgent } from '../claude/floor.js'
import { demoPath } from './data.js'

const CYCLE_MS = 8000
const MIN = 60_000

interface Spec {
  id: string
  project: string | null
  title: string
  state: AgentState
  /** Minutes passées dans l'état courant. */
  ago: number
  model: string
  actions: AgentAction[]
}
interface SubSpec {
  id: string
  parent: string
  /** Visible quand `Math.floor(now / 8000) % 4` en fait partie. */
  phases: number[]
  role: string
  task: string
  model: string
  actions: AgentAction[]
}

const SESSIONS: Spec[] = [
  { id: 'demo-s1', project: 'orbit-notes', title: 'Offline sync for notes', state: 'working', ago: 4, model: 'opus',
    actions: [{ verb: 'edit', target: 'sync.ts' }, { verb: 'read', target: 'store.ts' }, { verb: 'run', target: 'npm test' }, { verb: 'search', target: 'queue' }] },
  { id: 'demo-s2', project: 'orbit-notes', title: 'Review the migration plan', state: 'waiting', ago: 9, model: 'sonnet', actions: [] },
  { id: 'demo-s3', project: 'pixel-forge', title: 'GIF export pipeline', state: 'working', ago: 2, model: 'opus',
    actions: [{ verb: 'read', target: 'palette.ts' }, { verb: 'edit', target: 'encoder.ts' }, { verb: 'web', target: 'gif spec' }, { verb: 'run', target: 'npm run build' }] },
  { id: 'demo-s4', project: 'pixel-forge', title: 'Fix crash on empty frames', state: 'resting', ago: 40, model: 'sonnet', actions: [] },
  { id: 'demo-s5', project: 'tide-planner', title: 'Tide table parser', state: 'working', ago: 6, model: 'sonnet',
    actions: [{ verb: 'search', target: 'parseTide' }, { verb: 'edit', target: 'parser.ts' }, { verb: 'read', target: 'tides.json' }, { verb: 'run', target: 'npx vitest' }] },
  { id: 'demo-s6', project: 'tide-planner', title: 'Plan the sprint board', state: 'waiting', ago: 12, model: 'opus', actions: [] },
  { id: 'demo-s7', project: null, title: 'Scratch experiments', state: 'resting', ago: 55, model: 'haiku', actions: [] },
]

const SUBAGENTS: SubSpec[] = [
  { id: 'demo-a1', parent: 'demo-s1', phases: [0, 1, 2], role: 'general-purpose', task: 'Map every call site of the sync queue', model: 'sonnet',
    actions: [{ verb: 'search', target: 'enqueue' }, { verb: 'read', target: 'queue.ts' }, { verb: 'read', target: 'worker.ts' }, { verb: 'search', target: 'flush' }] },
  { id: 'demo-a2', parent: 'demo-s3', phases: [1, 2, 3], role: 'code-reviewer', task: 'Review the encoder changes', model: 'opus',
    actions: [{ verb: 'read', target: 'encoder.ts' }, { verb: 'run', target: 'git diff' }, { verb: 'read', target: 'palette.ts' }, { verb: 'edit', target: 'notes.md' }] },
]

/** Agents fictifs de l'étage, déterministes d'après `now` : deux sous-agents vont et viennent, les actions tournent. */
export function demoFloor(now: Date): RawAgent[] {
  const t = now.getTime()
  const step = Math.floor(t / CYCLE_MS)
  const phase = step % 4
  const iso = (agoMs: number) => new Date(t - agoMs).toISOString()
  const out: RawAgent[] = []
  SESSIONS.forEach((s, i) => {
    out.push({
      id: s.id, kind: 'session', parentId: null, state: s.state, title: s.title, role: null, model: s.model, task: null,
      action: s.state === 'working' ? s.actions[(step + i) % s.actions.length] : null,
      since: iso(s.ago * MIN), updatedAt: iso(s.state === 'working' ? (i + 1) * 3000 : s.ago * MIN),
      cwd: s.project ? demoPath(s.project) : '/demo/scratch', paths: [],
    })
    for (const a of SUBAGENTS.filter((x) => x.parent === s.id && x.phases.includes(phase))) {
      out.push({
        id: a.id, kind: 'subagent', parentId: s.id, state: 'working', title: null, role: a.role, model: a.model, task: a.task,
        action: a.actions[step % a.actions.length], since: iso(MIN), updatedAt: iso(2000),
        cwd: s.project ? demoPath(s.project) : '/demo/scratch', paths: [],
      })
    }
  })
  return out
}

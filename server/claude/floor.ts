import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ActionVerb, AgentAction, AgentState, FloorAgent } from '../../shared/types.js'
import { evidenceOf } from '../floor/evidence.js'
import { cleanText, oneLine, readRange, type ReadRange } from './history.js'

export const WORKING_MS = 10 * 60_000
export const WAITING_MS = 15 * 60_000
export const VISIBLE_MS = 60 * 60_000
export const TAIL_BYTES = 262_144
/** Plafond d'une lecture élargie, quand une fin de fichier jamais lue ne contient aucun enregistrement significatif. */
export const WIDE_BYTES = 2 * 1024 * 1024
/** `finished` ne compte plus si le sous-agent a écrit au moins ce temps après sa fiche : sa session l'a repris. */
export const RESUMED_MS = 10_000
/** Un sous-agent terminé ou trop ancien n'est revérifié qu'à cet intervalle. */
export const COLD_MS = 15_000
export const ACTION_MAX = 40
const PATHS_MAX = 20

export interface TailSummary {
  /** Dernier enregistrement significatif ; `startedAt` : horodatage de la demande qui a ouvert le tour. */
  turn: { open: boolean; startedAt: string | null; at: string } | null
  /** Dernier tool_use du tour ouvert, déjà réduit à son libellé court ; sinon null. */
  action: AgentAction | null
  /** Horodatage d'une question ou d'un plan posé à l'utilisateur et encore sans réponse ; sinon null. */
  asking: string | null
  title: string | null
  entrypoint: string | null
  cwd: string | null
  /** Chemins cités par les 20 derniers tool_use qui en citent (une liste chacun), du plus récent au plus ancien. */
  paths: string[][]
}

/** Outils qui attendent une réponse de l'utilisateur tant que leur résultat n'est pas écrit. */
const ASKING_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode'])

type Rec = Record<string, unknown>
type Block = Record<string, unknown>

function blocksOf(rec: Rec): Block[] {
  const content = (rec.message as { content?: unknown } | undefined)?.content
  return Array.isArray(content) ? content.filter((b): b is Block => !!b && typeof b === 'object') : []
}

/** Texte brut d'un message `user` (chaîne ou blocs `text`). */
function rawText(rec: Rec): string {
  const content = (rec.message as { content?: unknown } | undefined)?.content
  if (typeof content === 'string') return content
  return blocksOf(rec).map(b => (b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join(' ')
}

/** Résume la fin d'une transcription. `cutAtStart` : le texte commence au milieu d'une ligne, la première est ignorée. */
export function parseTail(text: string, opts: { cutAtStart: boolean }): TailSummary {
  const lines = text.split('\n')
  if (opts.cutAtStart) lines.shift()
  let turn = null as TailSummary['turn']
  let action = null as AgentAction | null
  const asked = new Map<unknown, string>()
  let customTitle: string | null = null
  let aiTitle: string | null = null
  let promptTitle: string | null = null
  let entrypoint: string | null = null
  let cwd: string | null = null
  const paths: string[][] = []
  /** Un enregistrement du tour en cours, ou le début d'un nouveau (début inconnu s'il précède le texte lu). */
  const open = (at: string) => { turn = { open: true, startedAt: turn ? (turn.open ? turn.startedAt : at) : null, at } }
  const close = (at: string) => {
    turn = { open: false, startedAt: turn?.startedAt ?? null, at }
    action = null
    asked.clear()
  }

  for (const line of lines) {
    if (!line.trim()) continue
    let rec: Rec
    try {
      const v = JSON.parse(line)
      if (!v || typeof v !== 'object') continue
      rec = v
    } catch { continue }
    const type = rec.type
    if (typeof rec.entrypoint === 'string') entrypoint = rec.entrypoint
    if (typeof rec.cwd === 'string') cwd = rec.cwd
    if (type === 'custom-title' && typeof rec.customTitle === 'string') customTitle = oneLine(rec.customTitle) || customTitle
    else if (type === 'ai-title' && typeof rec.aiTitle === 'string') aiTitle = oneLine(rec.aiTitle) || aiTitle
    else if (type === 'last-prompt' && typeof rec.lastPrompt === 'string') promptTitle = cleanText(rec.lastPrompt) ?? promptTitle

    const at = rec.timestamp
    if (typeof at !== 'string') continue
    if (type === 'user') {
      if (rec.isMeta) continue
      const results = blocksOf(rec).filter(b => b.type === 'tool_result')
      const text = rawText(rec)
      if (results.length) {
        for (const b of results) asked.delete(b.tool_use_id)
        open(at)
      } else if (text.trimStart().startsWith('[Request interrupted by user')) {
        close(at)
      } else {
        // Demande tapée : elle ouvre un tour, ou s'ajoute au tour en cours ; une notification de Claude Code n'est pas une réponse.
        if (!turn?.open) action = null
        if (cleanText(text)) asked.clear()
        turn = { open: true, startedAt: turn?.open ? turn.startedAt : at, at }
      }
    } else if (type === 'assistant') {
      const msg = rec.message as { stop_reason?: unknown; model?: unknown } | undefined
      // Une réponse fabriquée par Claude Code (erreur d'API) clôt le tour : plus rien ne travaille.
      const closed = msg?.stop_reason === 'end_turn' || rec.isApiErrorMessage === true || msg?.model === '<synthetic>'
      for (const b of blocksOf(rec)) {
        if (b.type !== 'tool_use' || typeof b.name !== 'string') continue
        const input = b.input && typeof b.input === 'object' ? (b.input as Record<string, unknown>) : {}
        action = actionOf({ name: b.name, input })
        if (ASKING_TOOLS.has(b.name)) asked.set(b.id, at)
        const cited = evidenceOf(b.name, input)
        if (cited.length) paths.push(cited)
      }
      if (closed) close(at)
      else open(at)
    } else if (type === 'system' && rec.subtype === 'turn_duration') {
      close(at)
    }
  }
  return {
    turn, action, asking: [...asked.values()].pop() ?? null, title: customTitle ?? aiTitle ?? promptTitle, entrypoint, cwd,
    paths: paths.slice(-PATHS_MAX).reverse(),
  }
}

const basename = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const clip = (s: string | null): string | null => {
  if (s === null) return null
  const chars = [...s.replace(/\s+/g, ' ').trim()]
  return chars.length > ACTION_MAX ? chars.slice(0, ACTION_MAX - 1).join('') + '…' : chars.join('')
}
function hostOf(url: unknown): string | null {
  if (typeof url !== 'string') return null
  try { return new URL(url).hostname || null } catch { return null }
}

/** Libellé court de ce que fait un outil : un verbe et une cible d'au plus `ACTION_MAX` caractères. */
export function actionOf(tool: { name: string; input: Record<string, unknown> }): AgentAction {
  const { name, input } = tool
  const make = (verb: ActionVerb, target: string | null): AgentAction => ({ verb, target: clip(target) })
  switch (name) {
    case 'Edit': case 'Write': case 'MultiEdit': case 'NotebookEdit': {
      const p = str(input.file_path) ?? str(input.notebook_path)
      return make('edit', p && basename(p))
    }
    case 'Read': { const p = str(input.file_path); return make('read', p && basename(p)) }
    case 'Bash': case 'PowerShell': return make('run', str(input.description))
    case 'Grep': case 'Glob': return make('search', str(input.pattern))
    case 'Agent': case 'Task': return make('delegate', str(input.description))
    case 'WebFetch': return make('web', hostOf(input.url))
    case 'WebSearch': return make('web', str(input.query))
    default: return make('other', name.split('__').filter(Boolean).pop() ?? name)
  }
}

/** Faux seulement pour les sessions pilotées par un SDK (`sdk-cli`, `sdk-ts`…). */
export function isInteractive(entrypoint: string | null): boolean {
  return !(entrypoint ?? '').startsWith('sdk-')
}

/** État d'une session d'après son dernier tour ; null : ne plus l'afficher. */
export function sessionState(
  s: TailSummary, now: Date, o: { interactive: boolean },
): { state: AgentState; since: string } | null {
  if (!s.turn) return null
  const age = now.getTime() - Date.parse(s.turn.at)
  if (s.asking && o.interactive) return age < VISIBLE_MS ? { state: 'waiting', since: s.asking } : null
  if (s.turn.open && age < WORKING_MS) return { state: 'working', since: s.turn.startedAt ?? s.turn.at }
  if (!s.turn.open && o.interactive && age < WAITING_MS) return { state: 'waiting', since: s.turn.at }
  if (age < VISIBLE_MS) return { state: 'resting', since: s.turn.at }
  return null
}

/** `paths` : chemins cités par chaque tool_use récent (voir `TailSummary`) ; comme `cwd`, ils ne quittent pas le serveur. */
export interface RawAgent extends Omit<FloorAgent, 'projectId'> { cwd: string | null; paths: string[][] }
export type FloorRead = { readable: true; agents: RawAgent[] } | { readable: false }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SUBAGENT_FILE = /^agent-(.+)\.jsonl$/

/** `at` : date d'écriture de la fiche. */
interface Meta { role: string | null; task: string | null; model: string | null; finished: boolean; at: number }
interface FileStat { size: number; mtimeMs: number; birthtimeMs: number }
type Cached<T> = { size: number; mtimeMs: number; value: T }

/**
 * Lecteur de l'étage : sessions et sous-agents Claude Code récents, lus dans le dossier des projets.
 * Au mieux : ne lève jamais. Un fichier inchangé (chemin, taille, date) n'est pas relu. Les caches ne gardent que ce que
 * le dernier passage a utilisé.
 */
export function createFloorReader(opts: {
  root: string
  now: () => Date
  read?: ReadRange
  stat?: (path: string) => Promise<FileStat>
}): () => Promise<FloorRead> {
  const read = opts.read ?? readRange
  const statOf = opts.stat ?? stat
  const tails = new Map<string, Cached<TailSummary>>()
  const metas = new Map<string, Cached<Meta | null>>()
  /** Sous-agents terminés ou trop anciens : date de leur dernière vérification. */
  const cold = new Map<string, number>()
  /** Chemins utilisés par le passage en cours. */
  const used = new Set<string>()
  /** Sessions dont un sous-agent travaillait au dernier passage : à regarder même si plus rien n'est récent chez elles. */
  let busy = new Set<string>()
  /** Dernier passage qui a regardé les sous-agents de toutes les sessions (au premier, puis tous les `WORKING_MS`). */
  let deepAt = -Infinity

  /**
   * Résumé de la fin d'un fichier. Sans enregistrement significatif dans cette fin : le résumé précédent reste vrai si tout
   * l'ajout a été lu ; sinon, une seule lecture plus large. `birth` : début connu de l'agent, faute de voir celui du tour.
   */
  async function tailOf(path: string, { size, mtimeMs }: FileStat, birth: string | null): Promise<TailSummary | null> {
    used.add(path)
    const prev = tails.get(path)
    if (prev && prev.size === size && prev.mtimeMs === mtimeMs) return prev.value
    const summary = async (bytes: number) => {
      const start = Math.max(0, size - bytes)
      return { start, value: parseTail((await read(path, start, size)).toString('utf8'), { cutAtStart: start > 0 }) }
    }
    try {
      let { start, value } = await summary(TAIL_BYTES)
      const known = prev && prev.size <= size && start <= prev.size ? prev.value : null
      if (!value.turn && !known && start > 0) ({ value } = await summary(WIDE_BYTES))
      if (known) {
        value = { ...value, title: value.title ?? known.title, entrypoint: value.entrypoint ?? known.entrypoint, cwd: value.cwd ?? known.cwd }
        if (!value.turn) value = { ...value, turn: known.turn, action: known.action, asking: known.asking, paths: known.paths }
      }
      if (value.turn && value.turn.startedAt === null) {
        // Début hors de la fin lue : celui du tour déjà suivi, sinon la naissance de l'agent, sinon maintenant. Il ne bouge plus ensuite.
        const { at } = value.turn
        const last = prev?.value.turn
        const same = last?.open && Date.parse(at) - Date.parse(last.at) < WORKING_MS
        value = { ...value, turn: { ...value.turn, startedAt: (same ? last.startedAt : null) ?? (birth && birth <= at ? birth : at) } }
      }
      tails.set(path, { size, mtimeMs, value })
      return value
    } catch { return null }
  }

  async function metaOf(path: string): Promise<Meta | null> {
    used.add(path)
    try {
      const s = await statOf(path)
      const hit = metas.get(path)
      if (hit && hit.size === s.size && hit.mtimeMs === s.mtimeMs) return hit.value
      let value: Meta | null = null
      try {
        const m = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>
        if (m && typeof m === 'object') {
          value = { role: str(m.agentType), task: str(m.description), model: str(m.model), finished: m.finished === true, at: s.mtimeMs }
        }
      } catch { /* fiche illisible : comme absente */ }
      metas.set(path, { size: s.size, mtimeMs: s.mtimeMs, value })
      return value
    } catch { return null }
  }

  async function scan(): Promise<FloorRead> {
    const now = opts.now()
    let dirs
    try { dirs = await readdir(opts.root, { withFileTypes: true }) } catch (e) {
      return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { readable: true, agents: [] } : { readable: false }
    }
    used.clear()
    const deep = now.getTime() - deepAt >= WORKING_MS
    if (deep) deepAt = now.getTime()
    const agents: RawAgent[] = []
    const nowBusy = new Set<string>()
    for (const d of dirs) {
      if (!d.isDirectory()) continue
      const folder = join(opts.root, d.name)
      let entries
      try { entries = await readdir(folder, { withFileTypes: true }) } catch { continue }
      // Par session : sa transcription et son dossier, s'ils existent (aucun `stat` perdu d'avance).
      const found = new Map<string, { file: boolean; dir: boolean }>()
      for (const ent of entries) {
        const file = ent.isFile() && ent.name.endsWith('.jsonl')
        const id = file ? ent.name.slice(0, -6) : ent.name
        if (!UUID.test(id) || (!file && !ent.isDirectory())) continue
        const f = found.get(id) ?? { file: false, dir: false }
        found.set(id, file ? { ...f, file } : { ...f, dir: true })
      }
      for (const [id, has] of found) {
        const out = await scanSession(folder, id, has, now, deep)
        if (out.some(a => a.kind === 'subagent' && a.state === 'working')) nowBusy.add(id)
        agents.push(...out)
      }
    }
    busy = nowBusy
    for (const cache of [tails, metas, cold]) for (const path of cache.keys()) if (!used.has(path)) cache.delete(path)
    return { readable: true, agents }
  }

  async function scanSession(folder: string, id: string, has: { file: boolean; dir: boolean }, now: Date, deep: boolean): Promise<RawAgent[]> {
    const fresh = (s: FileStat | null): s is FileStat => s !== null && now.getTime() - s.mtimeMs < VISIBLE_MS
    const look = async (path: string) => { try { return await statOf(path) } catch { return null } }
    const file = join(folder, `${id}.jsonl`)
    const subDir = join(folder, id, 'subagents')
    const own = has.file ? await look(file) : null
    if (!fresh(own) && !busy.has(id) && !(has.dir && (deep || fresh(await look(subDir))))) return []

    const children: RawAgent[] = []
    let names: string[] = []
    if (has.dir) try { names = await readdir(subDir) } catch { /* pas de sous-agents */ }
    for (const name of names) {
      const m = SUBAGENT_FILE.exec(name)
      if (!m) continue
      const path = join(subDir, name)
      const metaPath = join(subDir, `agent-${m[1]}.meta.json`)
      if (now.getTime() - (cold.get(path) ?? -Infinity) < COLD_MS) {
        used.add(path).add(metaPath)
        continue
      }
      cold.delete(path)
      const rest = () => { cold.set(path, now.getTime()); used.add(path) }
      const s = await look(path)
      if (!fresh(s)) { rest(); continue }
      const meta = await metaOf(metaPath)
      const over = (at: number) => meta?.finished === true && at <= meta.at + RESUMED_MS
      if (over(s.mtimeMs)) { rest(); continue }
      const tail = await tailOf(path, s, s.birthtimeMs > 0 ? new Date(s.birthtimeMs).toISOString() : null)
      if (!tail?.turn || over(Date.parse(tail.turn.at))) continue
      const st = sessionState(tail, now, { interactive: false })
      if (!st) continue
      children.push({
        id: `agent-${m[1]}`, kind: 'subagent', parentId: id, state: st.state, title: null,
        role: meta?.role ?? null, model: meta?.model ?? null, task: meta?.task ?? null,
        action: st.state === 'working' ? tail.action : null,
        since: st.since, updatedAt: tail.turn.at, cwd: tail.cwd, paths: tail.paths,
      })
    }

    // Une vieille session sans sous-agent vivant n'est pas lue.
    if (!own || (!fresh(own) && !children.length)) return []
    const summary = await tailOf(file, own, null)
    for (const c of children) c.cwd ??= summary?.cwd ?? null
    const working = children.filter(c => c.state === 'working').sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    const state = summary ? sessionState(summary, now, { interactive: isInteractive(summary.entrypoint) }) : null
    // Un sous-agent n'est listé que si sa session l'est.
    if (!summary || (!state && !working.length)) return []
    // Elle délègue : elle travaille, sauf si elle attend la réponse à une question.
    const delegates = working.length > 0 && !(summary.asking && state?.state === 'waiting')
    const parent: RawAgent = {
      id, kind: 'session', parentId: null, title: summary.title, role: null, model: null, task: null,
      state: delegates ? 'working' : state!.state,
      action: delegates
        ? (working[0].task ? actionOf({ name: 'Agent', input: { description: working[0].task } }) : { verb: 'delegate', target: null })
        : state!.state === 'working' ? summary.action : null,
      since: delegates ? summary.turn?.startedAt ?? working[0].since : state!.since,
      updatedAt: summary.turn?.at ?? working[0].updatedAt, cwd: summary.cwd, paths: summary.paths,
    }
    return [parent, ...children]
  }

  // Une seule lecture à la fois : les appels simultanés partagent la même promesse.
  let inflight: Promise<FloorRead> | null = null
  return () => {
    inflight ??= scan().catch((): FloorRead => ({ readable: false })).finally(() => { inflight = null })
    return inflight
  }
}

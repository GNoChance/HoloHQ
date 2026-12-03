import { open, readdir, stat } from 'node:fs/promises'
import { join, posix, win32 } from 'node:path'
import type { ClaudeConversation, ConversationsResult } from '../../shared/types.js'

export const ACTIVE_MS = 120_000
export const MAX_ITEMS = 5
export const MAX_SCANNED = 30
export const TEXT_MAX = 140
/** Taille des morceaux lus pour confirmer le `cwd` d'un fichier ; un fichier rejeté n'est jamais lu au-delà. */
const HEAD_BYTES = 65_536
/**
 * Plafond de la tête : la première ligne qui porte `cwd` peut dépasser 64 Kio (capture d'écran ou long collage
 * dans la première demande) ; on lit alors par morceaux jusqu'à sa fin, mais jamais plus loin que ce plafond.
 */
const HEAD_MAX = 16 * 1024 * 1024

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const RECOGNISED = new Set(['user', 'assistant', 'ai-title', 'custom-title', 'last-prompt'])

export type ReadRange = (file: string, start: number, end: number) => Promise<Buffer>

/** Lecture par défaut : les octets `[start, end)` du fichier. */
export const readRange: ReadRange = async (file, start, end) => {
  const fh = await open(file, 'r')
  try {
    const buf = Buffer.alloc(Math.max(0, end - start))
    const { bytesRead } = await fh.read(buf, 0, buf.length, start)
    return buf.subarray(0, bytesRead)
  } finally {
    await fh.close()
  }
}

export function claudeProjectsRoot(env: NodeJS.ProcessEnv, home: string): string {
  return env.CLAUDE_CONFIG_DIR ? join(env.CLAUDE_CONFIG_DIR, 'projects') : join(home, '.claude', 'projects')
}

/** Encodage de Claude Code : chaque caractère non alphanumérique devient `-` (perte d'information assumée). */
export function encodeProjectDir(projectPath: string): string {
  return projectPath.replace(/[^A-Za-z0-9]/g, '-')
}

/** Chemin comparable : normalisé pour l'OS ciblé ; sous Windows sans casse, `/` ramené à `\`, sans séparateur final. */
export function comparable(p: string, platform: NodeJS.Platform): string {
  if (platform === 'win32') return win32.normalize(p.replace(/\//g, '\\')).replace(/\\+$/, '').toLowerCase()
  return posix.normalize(p).replace(/\/+$/, '')
}

export function oneLine(s: string): string {
  return [...s.replace(/\s+/g, ' ').trim()].slice(0, TEXT_MAX).join('')
}

/** Balises que Claude Code injecte dans les messages `user` ; tout autre `<…>` est du texte de l'utilisateur. */
const CLAUDE_TAGS = [
  'command-name', 'command-message', 'command-args', 'local-command-stdout', 'local-command-stderr', 'local-command-caveat',
  'bash-input', 'bash-stdout', 'bash-stderr', 'system-reminder', 'user-prompt-submit-hook', 'task-notification',
].join('|')
const CLAUDE_BLOCK = new RegExp(`<(${CLAUDE_TAGS})(?:\\s[^>]*)?>[\\s\\S]*?</\\1>`, 'gi')
const CLAUDE_LONE_TAG = new RegExp(`</?(?:${CLAUDE_TAGS})(?:\\s[^>]*)?>`, 'gi')

/** Texte d'une demande : le nom d'une commande slash, sinon le texte sans les blocs balisés par Claude Code. */
export function cleanText(raw: string): string | null {
  const cmd = /<command-name>([\s\S]*?)<\/command-name>/.exec(raw)
  if (cmd) return oneLine(cmd[1]) || null
  const stripped = raw.replace(CLAUDE_BLOCK, ' ').replace(CLAUDE_LONE_TAG, ' ')
  return oneLine(stripped) || null
}

/** Texte tapé d'une ligne `user` ; null pour meta, sous-agent, tool_result seul ou contenu vide. */
function typedText(rec: Record<string, unknown>): string | null {
  if (rec.isMeta || rec.isSidechain) return null
  const content = (rec.message as { content?: unknown } | undefined)?.content
  if (typeof content === 'string') return cleanText(content)
  if (!Array.isArray(content)) return null
  const parts = content.flatMap(p => (p && p.type === 'text' && typeof p.text === 'string' ? [p.text as string] : []))
  return parts.length ? cleanText(parts.join(' ')) : null
}

interface Summary {
  cwd: string | null
  recognised: boolean
  customTitle: string | null
  aiTitle: string | null
  firstPrompt: string | null
  lastTyped: string | null
  lastPromptField: string | null
  branch: string | null
}
interface FileState {
  size: number; mtimeMs: number; offset: number
  /** Ligne incomplète en fin de lecture, gardée en octets pour ne pas couper un caractère multi-octet. */
  rest: Buffer
  summary: Summary
}

const emptySummary = (): Summary => ({
  cwd: null, recognised: false, customTitle: null, aiTitle: null, firstPrompt: null, lastTyped: null, lastPromptField: null, branch: null,
})
const freshState = (): FileState => ({ size: -1, mtimeMs: 0, offset: 0, rest: Buffer.alloc(0), summary: emptySummary() })

function applyLine(s: Summary, line: string): void {
  let rec: Record<string, unknown>
  try {
    const v = JSON.parse(line)
    if (!v || typeof v !== 'object') return
    rec = v
  } catch { return }
  const type = rec.type
  if (typeof type !== 'string') return
  if (RECOGNISED.has(type)) s.recognised = true
  if (s.cwd === null && typeof rec.cwd === 'string') s.cwd = rec.cwd
  if (typeof rec.gitBranch === 'string' && rec.gitBranch) s.branch = rec.gitBranch
  if (type === 'custom-title' && typeof rec.customTitle === 'string') s.customTitle = oneLine(rec.customTitle) || s.customTitle
  else if (type === 'ai-title' && typeof rec.aiTitle === 'string') s.aiTitle = oneLine(rec.aiTitle) || s.aiTitle
  else if (type === 'last-prompt' && typeof rec.lastPrompt === 'string') s.lastPromptField = cleanText(rec.lastPrompt) ?? s.lastPromptField
  else if (type === 'user') {
    const t = typedText(rec)
    if (t) {
      s.firstPrompt ??= t
      s.lastTyped = t
    }
  }
}

/** Ajoute des octets lus au résumé ; la dernière ligne sans saut de ligne reste dans `rest`. */
function ingest(st: FileState, chunk: Buffer, start: number): void {
  const buf = Buffer.concat([st.rest, chunk])
  let from = 0
  for (let nl = buf.indexOf(10, from); nl !== -1; nl = buf.indexOf(10, from)) {
    const line = buf.toString('utf8', from, nl).trim()
    if (line) applyLine(st.summary, line)
    from = nl + 1
  }
  st.rest = Buffer.from(buf.subarray(from))
  st.offset = start + chunk.length
}

/**
 * Lecteur de l'historique Claude Code local. Ne lève jamais : `{ readable: false }` seulement pour une
 * racine illisible ou des fichiers examinés sans aucune ligne reconnue. L'état incrémental (un fichier
 * en ajout seul n'est lu qu'à partir de ce qui a été ajouté) vit dans la fermeture.
 */
export function createHistoryReader(opts: {
  root: string; platform: NodeJS.Platform; now: () => Date; read?: ReadRange
}): (projectPath: string) => Promise<ConversationsResult> {
  const read = opts.read ?? readRange
  const cache = new Map<string, FileState>()

  /**
   * Tête : par morceaux de 64 Kio, jusqu'à la première ligne complète qui porte `cwd` (16 Mio au plus).
   * Un morceau sans fin de ligne est mis de côté au lieu d'être recollé à chaque tour.
   */
  async function readHead(file: string, size: number, st: FileState): Promise<void> {
    let pending: Buffer[] = []
    // Début des octets en attente : on n'ingère que s'il est toujours `st.offset` (sinon, octets déjà vus).
    let from = st.offset
    let at = from
    while (st.summary.cwd === null && at < size && at < HEAD_MAX) {
      const chunk = await read(file, at, Math.min(size, at + HEAD_BYTES, HEAD_MAX))
      if (st.offset !== from) return
      if (chunk.length === 0) break
      at += chunk.length
      pending.push(chunk)
      if (chunk.includes(10)) {
        ingest(st, Buffer.concat(pending), from)
        pending = []
        from = st.offset
      }
    }
    if (pending.length) ingest(st, Buffer.concat(pending), from)
    // Plafond atteint sans `cwd` : le fichier est abandonné, inutile de garder sa ligne incomplète.
    if (st.summary.cwd === null && st.offset >= HEAD_MAX) st.rest = Buffer.alloc(0)
  }

  /** Met à jour l'état d'un fichier : tête pour confirmer le `cwd`, puis seulement les octets ajoutés. */
  async function refresh(file: string, size: number, mtimeMs: number, target: string): Promise<FileState> {
    let st = cache.get(file)
    // Rétréci, ou réécrit à taille égale : on repart de zéro.
    if (st && (size < st.size || (size === st.size && mtimeMs !== st.mtimeMs))) st = undefined
    if (!st) { st = freshState(); cache.set(file, st) }
    await readHead(file, size, st)
    // Le reste du fichier n'est lu que s'il appartient à ce projet ; le résumé de la tête reste valable pour un autre.
    const cwd = st.summary.cwd
    if (cwd !== null && comparable(cwd, opts.platform) === target && st.offset < size) {
      const from = st.offset
      const tail = await read(file, from, size)
      if (st.offset === from) ingest(st, tail, from)
    }
    st.size = size
    st.mtimeMs = mtimeMs
    return st
  }

  function toItem(id: string, st: FileState, now: number): ClaudeConversation {
    const s = st.summary
    return {
      id,
      title: s.customTitle ?? s.aiTitle ?? s.firstPrompt,
      updatedAt: new Date(st.mtimeMs).toISOString(),
      branch: s.branch,
      lastPrompt: s.lastPromptField ?? s.lastTyped,
      active: now - st.mtimeMs < ACTIVE_MS,
    }
  }

  // Un appel à la fois : deux lectures simultanées (focus et visibilitychange, relecture au clic pendant
  // la relecture périodique) partageraient l'état incrémental des fichiers et sauteraient des octets.
  let queue: Promise<unknown> = Promise.resolve()
  return projectPath => {
    const next = queue.then(() => readProject(projectPath))
    queue = next.catch(() => {})
    return next
  }

  async function readProject(projectPath: string): Promise<ConversationsResult> {
    try {
      const wanted = encodeProjectDir(projectPath).toLowerCase()
      const target = comparable(projectPath, opts.platform)
      let names: string[]
      try { names = await readdir(opts.root) } catch (e) {
        return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { readable: true, items: [] } : { readable: false }
      }
      // `C--Users-x` et `c--Users-x` peuvent coexister : on réunit les fichiers de tous les dossiers candidats.
      const files: Array<{ id: string; path: string; size: number; mtimeMs: number }> = []
      for (const name of names.filter(n => n.toLowerCase() === wanted)) {
        const folder = join(opts.root, name)
        let entries
        try { entries = await readdir(folder, { withFileTypes: true }) } catch (e) {
          if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
          return { readable: false }
        }
        for (const ent of entries) {
          const id = ent.name.slice(0, -'.jsonl'.length)
          if (!ent.isFile() || !ent.name.endsWith('.jsonl') || !UUID.test(id)) continue
          const path = join(folder, ent.name)
          try {
            const s = await stat(path)
            files.push({ id, path, size: s.size, mtimeMs: s.mtimeMs })
          } catch { /* fichier disparu entre-temps */ }
        }
      }
      files.sort((a, b) => b.mtimeMs - a.mtimeMs)

      const now = opts.now().getTime()
      const items: ClaudeConversation[] = []
      let scanned = 0
      let recognised = false
      for (const f of files) {
        if (items.length >= MAX_ITEMS || scanned >= MAX_SCANNED) break
        let st: FileState
        try { st = await refresh(f.path, f.size, f.mtimeMs, target) } catch { continue }
        scanned++
        if (st.summary.recognised) recognised = true
        const cwd = st.summary.cwd
        if (cwd !== null && comparable(cwd, opts.platform) === target && st.summary.firstPrompt !== null) {
          items.push(toItem(f.id, st, now))
        }
      }
      if (scanned > 0 && !recognised) return { readable: false }
      return { readable: true, items }
    } catch {
      return { readable: false }
    }
  }
}


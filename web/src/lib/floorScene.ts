import type { AgentAction, AgentState, FloorAgent, FloorData, Tier } from '../../../shared/types'
import type { T } from '../i18n/I18n'
import { MODEL_MAX, ROLE_MAX } from './floorFigures'
import { ellipsize, textCols } from './floorText'
import { hashId } from './orbits'

export { ellipsize }

/** Agents dessinés au plus par zone ; le reste devient « +N ». */
export const MAX_PER_ZONE = 6
/** Un projet sans agent reste une grande zone si sa dernière activité date de moins de 24 h. */
export const BIG_MS = 24 * 3600_000
/** Zone des agents hors de tout projet connu. */
export const OUTSIDE = 'outside'
/** Variables CSS du thème indexées par `roleTone` (couleur du corps des personnages) : six couleurs distinctes dans chaque thème (pas `--warn`, alias de `--c2`). */
export const ROLE_TONES = ['--c', '--ok', '--node', '--c2', '--err', '--muted'] as const

export interface SceneAgent {
  id: string
  kind: 'session' | 'subagent'
  parentId: string | null
  state: AgentState
  /** Titre d'une session, tâche d'un sous-agent ; null : « Sans titre » à l'affichage. */
  label: string | null
  role: string | null
  model: string | null
  task: string | null
  action: AgentAction | null
  since: string
  /** null : hors projet (aucun projet, ou projet inconnu de la liste). */
  projectId: string | null
  /** Parti des données : encore dessiné le temps de sa sortie (`withLeaving`), sans clic. */
  leaving?: boolean
}
/** `name: null` = « Hors projet », traduit à l'affichage. */
export interface SceneZone { id: string; name: string | null; big: boolean; tier: Tier | null; agents: SceneAgent[]; overflow: number }
export interface Scene { zones: SceneZone[]; counts: Record<AgentState, number> }

const time = (iso: string | null): number => {
  const v = iso ? new Date(iso).getTime() : NaN
  return Number.isNaN(v) ? -Infinity : v
}

/** Sessions par identifiant, chacune suivie de ses sous-agents ; un sous-agent sans sa session est une famille à lui seul. Rien ne dépend de l'état. */
function families(agents: FloorAgent[]): FloorAgent[][] {
  const byId = [...agents].sort((a, b) => (a.id < b.id ? -1 : 1))
  const sessions = new Set(byId.filter((a) => a.kind === 'session').map((a) => a.id))
  const heads = byId.filter((a) => a.kind === 'session' || !a.parentId || !sessions.has(a.parentId))
  return heads.map((h) => (h.kind === 'session' ? [h, ...byId.filter((a) => a.kind === 'subagent' && a.parentId === h.id)] : [h]))
}

/**
 * Agents dessinés d'une zone : ceux qui l'étaient déjà (`kept`) le restent ; puis les familles entières tant qu'elles
 * tiennent. Une famille trop grande est tronquée plutôt que cachée si elle est la première ou déjà dessinée.
 */
function cut(fams: FloorAgent[][], kept: ReadonlySet<string>): { shown: FloorAgent[]; overflow: number } {
  const all = fams.flat()
  const shown = new Set(all.filter((a) => kept.has(a.id)).slice(0, MAX_PER_ZONE))
  for (const fam of fams) {
    const more = fam.filter((a) => !shown.has(a))
    const room = MAX_PER_ZONE - shown.size
    if (more.length > room && shown.size > 0 && !shown.has(fam[0])) break
    for (const a of more.slice(0, room)) shown.add(a)
  }
  return { shown: all.filter((a) => shown.has(a)), overflow: all.length - shown.size }
}

const toScene = (a: FloorAgent, projectId: string | null): SceneAgent => ({
  id: a.id, kind: a.kind, parentId: a.parentId, state: a.state, label: a.kind === 'session' ? a.title : a.task,
  role: a.role, model: a.model, task: a.task, action: a.action, since: a.since, projectId,
})

/**
 * Modèle de l'étage : une zone par projet (plus « hors projet » s'il a des agents), triées, avec les comptes par état.
 * `kept` : les agents de la scène précédente ; dans une zone trop pleine, un nouveau venu ne prend la place de personne.
 */
export function buildScene(data: FloorData, now: Date, kept: ReadonlySet<string> = new Set()): Scene {
  const known = new Set(data.projects.map((p) => p.id))
  const byZone = new Map<string, FloorAgent[]>()
  const counts: Record<AgentState, number> = { working: 0, waiting: 0, resting: 0 }
  for (const a of data.agents) {
    counts[a.state]++
    const zone = a.projectId !== null && known.has(a.projectId) ? a.projectId : OUTSIDE
    byZone.set(zone, [...(byZone.get(zone) ?? []), a])
  }
  const zoneOf = (id: string, name: string | null, tier: Tier | null, lastActivity: string | null) => {
    const agents = byZone.get(id) ?? []
    const { shown, overflow } = cut(families(agents), kept)
    const big = agents.length > 0 || now.getTime() - time(lastActivity) < BIG_MS
    return { zone: { id, name, big, tier, agents: shown.map((a) => toScene(a, id === OUTSIDE ? null : id)), overflow }, count: agents.length, last: time(lastActivity) }
  }
  const entries = data.projects.map((p) => zoneOf(p.id, p.name, p.tier, p.lastActivity))
  if (byZone.has(OUTSIDE)) entries.push(zoneOf(OUTSIDE, null, null, null))
  const rank = (e: (typeof entries)[number]) => (!e.zone.big ? 2 : e.zone.id === OUTSIDE ? 1 : 0)
  entries.sort((a, b) => rank(a) - rank(b) || b.count - a.count || b.last - a.last || (a.zone.id < b.zone.id ? -1 : 1))
  return { zones: entries.map((e) => e.zone), counts }
}

/** Rôles connus de sous-agents : un nom court traduit, `floor.role.<id>` (id en minuscules), et une teinte à eux. */
export const KNOWN_ROLES = ['general-purpose', 'code-reviewer', 'explore', 'plan', 'claude-code-guide', 'web-fetch'] as const
type KnownRole = (typeof KNOWN_ROLES)[number]

/** Rôle sans le nom de son plugin : `plugin:code-reviewer` se lit `code-reviewer`. */
const bareRole = (role: string) => role.split(':').pop() || role

/** Teinte d'un rôle, stable, index dans `ROLE_TONES` : 0 pour une session, 1 à 5 pour un sous-agent. */
export function roleTone(role: string | null): number {
  if (role === null) return 0
  const id = bareRole(role).toLowerCase()
  const known = (KNOWN_ROLES as readonly string[]).indexOf(id)
  return 1 + (known >= 0 ? Math.min(known, ROLE_TONES.length - 2) : hashId(id) % (ROLE_TONES.length - 1))
}

/** Texte de la bulle : le verbe traduit et sa cible ; `run` sans cible dit seulement qu'une commande tourne. */
export function actionText(action: AgentAction, t: T): string {
  if (action.verb === 'run' && !action.target) return t('floor.verb.runNone')
  return t(`floor.verb.${action.verb}`, { target: action.target ?? '' }).trim()
}

/** Durée de la sortie d'un agent parti des données (animation de départ). */
export const LEAVE_MS = 1200
export interface Leaving { agent: SceneAgent; zoneId: string; until: number }

const placed = (s: Scene) => new Map(s.zones.flatMap((z) => z.agents.map((a) => [a.id, { agent: a, zoneId: z.id }] as const)))

/**
 * Agents en sortie après une nouvelle scène : ceux de `prev` absents de `next` partent jusqu'à `now + LEAVE_MS`,
 * depuis leur zone ; une sortie en cours garde sa fin ; un agent revenu ou une sortie finie quittent la liste.
 * `prev` et `next` sont des scènes brutes (sans les agents en sortie).
 */
export function updateLeaving(prev: Scene | null, next: Scene, leaving: Leaving[], now: number): Leaving[] {
  const present = placed(next)
  const kept = leaving.filter((l) => l.until > now && !present.has(l.agent.id))
  if (!prev) return kept
  const known = new Set(kept.map((l) => l.agent.id))
  const gone = [...placed(prev).values()].filter((p) => !present.has(p.agent.id) && !known.has(p.agent.id))
  return [...kept, ...gone.map((p) => ({ agent: p.agent, zoneId: p.zoneId, until: now + LEAVE_MS }))]
}

/** La scène avec ses agents en sortie remis dans leur zone (marqués `leaving`) ; une zone disparue les perd. */
export function withLeaving(scene: Scene, leaving: Leaving[]): Scene {
  if (leaving.length === 0) return scene
  const present = placed(scene)
  return {
    ...scene,
    zones: scene.zones.map((z) => {
      const extra = leaving.filter((l) => l.zoneId === z.id && !present.has(l.agent.id))
      return extra.length ? { ...z, agents: [...z.agents, ...extra.map((l) => ({ ...l.agent, leaving: true }))] } : z
    }),
  }
}

/** Bulle : au plus 40 caractères pour une session (comme la cible envoyée par le serveur), 24 pour un sous-agent. */
export const BUBBLE_MAX = { session: 40, subagent: 24 } as const
/** Texte de la bulle d'un agent en fonction (null sinon, ou sans action connue). */
export function bubbleText(a: SceneAgent, t: T): string | null {
  return a.state === 'working' && a.action ? ellipsize(actionText(a.action, t), BUBBLE_MAX[a.kind]) : null
}

/** Court sans couper un mot : le nom s'il tient, sinon sa première partie (coupée à - _ ou espace), « … » en dernier recours. */
function shortWord(name: string, max: number): string {
  if (textCols(name) <= max) return name
  return ellipsize(name.split(/[-_ ]+/).find(Boolean) ?? name, max)
}

/** Nom court d'un rôle pour l'étiquette : traduit s'il est connu, sinon raccourci sans couper un mot. La fiche garde le rôle entier. */
export function roleName(role: string, t: T): string {
  const bare = bareRole(role)
  const id = bare.toLowerCase()
  return (KNOWN_ROLES as readonly string[]).includes(id) ? t(`floor.role.${id as KnownRole}`) : shortWord(bare, ROLE_MAX)
}

/** Nom court d'un modèle : la famille d'un modèle Claude (opus, sonnet, haiku, fable), sinon raccourci sans couper un mot. */
export function modelName(model: string): string {
  return /opus|sonnet|haiku|fable/i.exec(model)?.[0].toLowerCase() ?? shortWord(model, MODEL_MAX)
}

/** Étiquette d'un sous-agent : « rôle · modèle », ou l'un des deux s'il manque l'autre. */
export function tagText(a: SceneAgent, t: T): string {
  return [a.role && roleName(a.role, t), a.model && modelName(a.model)].filter(Boolean).join(' · ')
}

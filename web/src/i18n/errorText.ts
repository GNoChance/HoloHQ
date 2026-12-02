import type { ApiErrorBody, ErrorVars } from '../../../shared/errors'
import { ApiError } from '../api'
import type { Key } from './en'
import type { T } from './I18n'

/** Libellé affiché pour chaque identifiant de champ que le serveur place dans `vars.field` (repris des Réglages quand il existe). */
const FIELD_LABELS: Record<string, Key> = {
  projectsRoot: 'settings.newProjectsRoot',
  roots: 'settings.roots',
  language: 'settings.language',
  exclude: 'settings.exclude',
  labelSet: 'settings.labelSet',
  editorCommand: 'settings.editor',
  terminal: 'settings.terminal',
  owner: 'settings.account',
  skills: 'skills.title',
  'skills.resume': 'settings.skillResume',
  'skills.wrapUp': 'settings.skillWrapUp',
  'skills.kickoff': 'settings.skillKickoff',
  appearance: 'settings.theme',
  enabled: 'settings.autostart',
  title: 'fields.title',
  theme: 'settings.theme',
  effort: 'matrix.effort',
  impact: 'matrix.impact',
  dueOn: 'fields.dueOn',
}

/** Traduit un code d'erreur ; `undefined` si le code est inconnu de l'interface (version plus récente du serveur). */
function byCode(code: string | undefined, vars: ErrorVars | undefined, t: T): string | undefined {
  if (!code) return undefined
  const key = `errors.${code}` as Key
  // `reason` (réglages refusés) est lui-même une clé traduite quand elle existe ; `field` devient le libellé du champ.
  let shown = vars
  if (vars && typeof vars.reason === 'string') {
    const rk = `errors.reason.${vars.reason}` as Key
    const r = t(rk)
    if (r !== rk) shown = { ...shown, reason: r }
  }
  if (vars && typeof vars.field === 'string' && Object.hasOwn(FIELD_LABELS, vars.field)) shown = { ...shown, field: t(FIELD_LABELS[vars.field]) }
  const text = t(key, shown)
  // clé absente, ou texte dont une variable manque (ex. `github` sans `detail`) : on laisse le message reçu
  return text === key || /\{\w+\}/.test(text) ? undefined : text
}

/** Texte d'une erreur pour l'interface : traduit par code si connu, sinon le message reçu, jamais vide ni une clé brute. */
export function errorText(e: unknown, t: T): string {
  if (e instanceof ApiError) {
    const text = byCode(e.code, e.vars, t)
    if (text) return text
  }
  if (e instanceof Error && e.message) return e.message
  const detail = e instanceof Error || e === undefined || e === null ? '' : String(e)
  return detail ? t('errors.internal', { detail }) : t('errors.unknown')
}

/** Même chose pour un corps d'erreur déjà reçu (ex. `launchError` de POST /api/new-project). */
export function bodyErrorText(body: ApiErrorBody, t: T): string {
  return byCode(body.code, body.vars, t) ?? (body.error || t('errors.unknown'))
}

/** Erreur gardée brute dans l'état d'un composant : elle est traduite au rendu, donc suit un changement de langue. */
export type Failure = { error: unknown }
export const fail = (error: unknown): Failure => ({ error })
/** Message affiché : un texte déjà prêt, ou une erreur traduite au rendu. */
export const shown = (m: string | Failure, t: T): string => (typeof m === 'string' ? m : errorText(m.error, t))

/** Message de statut gardé sous forme de clé (et non de texte) : il suit un changement de langue. */
export type Notice = { key: Key; vars?: Record<string, string | number> }
export const notice = (key: Key, vars?: Record<string, string | number>): Notice => ({ key, vars })
/** Texte d'un statut : une clé traduite, ou une erreur traduite au rendu. */
export const noticeText = (m: Notice | Failure, t: T): string => ('key' in m ? t(m.key, m.vars) : errorText(m.error, t))

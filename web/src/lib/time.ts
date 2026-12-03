import type { Key } from '../i18n/en'
import type { Lang } from '../../../shared/types'

type T = (key: Key, vars?: Record<string, string | number>) => string

/** Temps écoulé en unité entière : minutes sous 1 h, heures sous 24 h, puis jours ; null sous une minute (ou date future). */
function elapsed(iso: string, now: Date): { unit: 'min' | 'h' | 'd'; n: number } | null {
  const s = (now.getTime() - new Date(iso).getTime()) / 1000
  if (!(s >= 60)) return null
  const min = Math.floor(s / 60)
  if (min < 60) return { unit: 'min', n: min }
  const h = Math.floor(min / 60)
  if (h < 24) return { unit: 'h', n: h }
  return { unit: 'd', n: Math.floor(h / 24) }
}

/** Il y a combien de temps (« il y a 5 min », « hier »). */
export function ago(iso: string, now: Date, t: T): string {
  const e = elapsed(iso, now)
  if (!e) return t('time.justNow')
  if (e.unit === 'min') return t('time.minutesAgo', { n: e.n })
  if (e.unit === 'h') return t('time.hoursAgo', { n: e.n })
  return e.n === 1 ? t('time.yesterday') : t('time.daysAgo', { n: e.n })
}

/** Depuis combien de temps (« 40 min », « 2 h », « 3 j ») : à placer dans une phrase comme `floor.since`. */
export function duration(iso: string, now: Date, t: T): string {
  const e = elapsed(iso, now)
  if (!e) return t('time.underMinute')
  return t(e.unit === 'min' ? 'time.minutes' : e.unit === 'h' ? 'time.hours' : 'time.days', { n: e.n })
}

/** Date courte (« 3 déc. » / « 3 Dec ») dans la langue de l'interface. */
export function fmtDate(iso: string, lang: Lang): string {
  return new Date(iso).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short' })
}

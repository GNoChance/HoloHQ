import type { Key } from '../i18n/en'

type T = (key: Key, vars?: Record<string, string | number>) => string

export function ago(iso: string, now: Date, t: T): string {
  const s = (now.getTime() - new Date(iso).getTime()) / 1000
  if (!(s >= 60)) return t('time.justNow')
  const min = Math.floor(s / 60)
  if (min < 60) return t('time.minutesAgo', { n: min })
  const h = Math.floor(min / 60)
  if (h < 24) return t('time.hoursAgo', { n: h })
  const d = Math.floor(h / 24)
  return d === 1 ? t('time.yesterday') : t('time.daysAgo', { n: d })
}

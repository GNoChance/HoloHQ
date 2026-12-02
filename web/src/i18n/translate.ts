import type { Lang } from '../../../shared/types'

export type Entry = string | { one: string; other: string }
export type Dict = { [key: string]: Entry }

type Vars = Record<string, string | number>

/** Anglais : singulier seulement pour 1. Français : singulier pour 0 et 1. */
function pickPlural(lang: Lang, entry: { one: string; other: string }, count: number): string {
  const singular = lang === 'fr' ? count <= 1 : count === 1
  return singular ? entry.one : entry.other
}

/** Cherche la clé dans la langue active, puis en anglais, puis rend la clé elle-même. */
export function translate(lang: Lang, dicts: Record<Lang, Dict>, key: string, vars?: Vars): string {
  const entry = dicts[lang]?.[key] ?? dicts.en?.[key]
  if (entry === undefined) return key
  const raw = typeof entry === 'string' ? entry : pickPlural(lang, entry, Number(vars?.count ?? 0))
  return raw.replace(/\{(\w+)\}/g, (whole, name: string) => (vars && name in vars ? String(vars[name]) : whole))
}

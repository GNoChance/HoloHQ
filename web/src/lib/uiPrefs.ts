import type { Lang } from '../../../shared/types'
import { DEFAULT_APPEARANCE, FLOOR_VIEWS, THEME_IDS, type Appearance, type CustomColors, type FloorView } from '../../../shared/themes'

/**
 * Langue et apparence de la dernière config chargée, gardées dans le navigateur : l'écran de chargement
 * (ou d'erreur) s'affiche déjà dans la bonne langue et le bon thème, avant la réponse de /api/config.
 */
export interface UiPrefs { language: Lang; appearance: Appearance }
export const DEFAULT_UI_PREFS: UiPrefs = { language: 'en', appearance: DEFAULT_APPEARANCE }

type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void }
const KEY = 'holohq.ui'

/** localStorage, ou undefined s'il est inaccessible (navigation privée, stockage bloqué) : la simple lecture peut lever. */
function browserStore(): Store | undefined {
  try {
    return globalThis.localStorage ?? undefined
  } catch {
    return undefined
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function customOf(v: unknown): CustomColors | undefined {
  if (!isObj(v) || typeof v.accent !== 'string' || typeof v.accent2 !== 'string' || (v.mode !== 'dark' && v.mode !== 'light')) return undefined
  return { accent: v.accent, accent2: v.accent2, mode: v.mode }
}

/** Valeur relue : chaque champ inconnu revient au défaut (anglais, Holo) ; le ThemeProvider écarte en plus un Perso aux couleurs invalides. */
export function readUiPrefs(store: Store | undefined = browserStore()): UiPrefs {
  let raw: unknown
  try {
    raw = JSON.parse(store?.getItem(KEY) ?? 'null')
  } catch {
    return DEFAULT_UI_PREFS
  }
  if (!isObj(raw)) return DEFAULT_UI_PREFS
  const a = isObj(raw.appearance) ? raw.appearance : {}
  const theme = (THEME_IDS as readonly unknown[]).includes(a.theme) ? (a.theme as Appearance['theme']) : DEFAULT_APPEARANCE.theme
  const effects = a.effects === 'full' || a.effects === 'subtle' ? a.effects : DEFAULT_APPEARANCE.effects
  const custom = customOf(a.custom)
  const floor = (FLOOR_VIEWS as readonly unknown[]).includes(a.floor) ? { floor: a.floor as FloorView } : {}
  return {
    language: raw.language === 'fr' || raw.language === 'en' ? raw.language : DEFAULT_UI_PREFS.language,
    appearance: custom ? { theme, custom, effects, ...floor } : { theme, effects, ...floor },
  }
}

export function saveUiPrefs(prefs: UiPrefs, store: Store | undefined = browserStore()): void {
  try {
    store?.setItem(KEY, JSON.stringify(prefs))
  } catch {
    /* stockage plein ou bloqué : le prochain chargement repartira des valeurs par défaut */
  }
}

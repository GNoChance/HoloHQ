import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { PRESETS, resolveTheme, themeVars, type Appearance, type Effects, type Theme } from '../../../shared/themes'

const ThemeContext = createContext<{ theme: Theme; effects: Effects }>({ theme: PRESETS.holo, effects: 'full' })
const PreviewContext = createContext<(a: Appearance | null) => void>(() => {})

/** Clé de valeur d'une apparence : deux objets aux mêmes valeurs ont la même clé. */
const keyOf = (a: Appearance) => [a.theme, a.effects, a.custom?.accent, a.custom?.accent2, a.custom?.mode].join('|')

/**
 * Applique l'apparence à la page : variables CSS sur <html>, plus `data-mode` (dark/light) et `data-effects` (full/subtle).
 * Les composants qui dessinent eux-mêmes leurs couleurs (globe, carte des idées) lisent `useTheme()` et `useEffects()`.
 * Un aperçu (`useAppearancePreview`) remplace l'apparence enregistrée tant qu'elle ne change pas.
 */
export function ThemeProvider({ appearance, children }: { appearance: Appearance; children: ReactNode }) {
  const [preview, setPreview] = useState<Appearance | null>(null)
  // Nouvelle apparence enregistrée (config rechargée après « Enregistrer ») : l'aperçu a fait son office.
  const savedKey = keyOf(appearance)
  const [seenKey, setSeenKey] = useState(savedKey)
  if (seenKey !== savedKey) {
    setSeenKey(savedKey)
    setPreview(null)
  }
  const { theme: id, custom, effects: rawEffects } = preview ?? appearance
  const effects: Effects = rawEffects === 'subtle' ? 'subtle' : 'full'
  // Dépendances par valeur : un nouvel objet de config aux mêmes valeurs ne recrée pas le thème (ni les matériaux du globe).
  const [accent, accent2, mode] = [custom?.accent, custom?.accent2, custom?.mode]
  const theme = useMemo(
    () => resolveTheme({ theme: id, custom: accent !== undefined && accent2 !== undefined && mode !== undefined ? { accent, accent2, mode } : undefined, effects: 'full' }),
    [id, accent, accent2, mode],
  )
  // Avant la peinture : pas d'éclair aux couleurs précédentes.
  useLayoutEffect(() => {
    const root = document.documentElement
    for (const [name, value] of Object.entries(themeVars(theme, effects))) root.style.setProperty(name, value)
    root.dataset.mode = theme.mode
    root.dataset.effects = effects
  }, [theme, effects])
  const value = useMemo(() => ({ theme, effects }), [theme, effects])
  return (
    <PreviewContext.Provider value={setPreview}>
      <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
    </PreviewContext.Provider>
  )
}

export function useTheme(): Theme {
  return useContext(ThemeContext).theme
}

export function useEffects(): Effects {
  return useContext(ThemeContext).effects
}

/**
 * Aperçu de `appearance` sur toute la page tant que le composant est monté (Réglages, écran Bienvenue).
 * Démonté (Annuler, Échap), l'apparence enregistrée revient. Après `keep()` (enregistrement réussi),
 * l'aperçu reste affiché jusqu'à ce que la config rechargée l'apporte : pas d'éclair de l'ancienne apparence.
 */
export function useAppearancePreview(appearance: Appearance): { keep: () => void } {
  const setPreview = useContext(PreviewContext)
  const kept = useRef(false)
  const latest = useRef(appearance)
  latest.current = appearance
  const key = keyOf(appearance)
  useLayoutEffect(() => {
    setPreview(latest.current)
  }, [key, setPreview])
  useLayoutEffect(
    () => () => {
      if (!kept.current) setPreview(null)
    },
    [setPreview],
  )
  return useMemo(() => ({ keep: () => void (kept.current = true) }), [])
}

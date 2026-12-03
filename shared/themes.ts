import { ensureContrast, mix, parseHex, toHex, type Rgb } from './color.js'

/** Thèmes de couleurs : une seule source, appliquée à la page en variables CSS et lue par le globe. */
export type ThemeId = 'holo' | 'mars' | 'terminal' | 'nebula' | 'day' | 'custom'
export type Effects = 'full' | 'subtle'
export interface Theme {
  id: ThemeId; mode: 'dark' | 'light'; bg: string; bg2: string; panelA: string; panelB: string; line: string
  text: string; title: string; muted: string; accent: string; accent2: string; ok: string; err: string
  /** Intensité des lueurs, entre 0 et 1. */
  glow: number
}
export interface CustomColors { accent: string; accent2: string; mode: 'dark' | 'light' }
export type FloorView = 'planets' | 'tower' | 'openspace'
export const FLOOR_VIEWS: readonly FloorView[] = ['planets', 'tower', 'openspace']
/** Rendu de l'étage ; `floor` absent = planètes (le défaut garde la forme des configs existantes). */
export interface Appearance { theme: ThemeId; custom?: CustomColors; effects: Effects; floor?: FloorView }
export const floorViewOf = (a: Appearance): FloorView => a.floor ?? 'planets'

export const THEME_IDS: readonly ThemeId[] = ['holo', 'mars', 'terminal', 'nebula', 'day', 'custom']
export const DEFAULT_APPEARANCE: Appearance = { theme: 'holo', effects: 'full' }

/** Bordure : l'accent à un tiers d'opacité (comme `--line` de Holo). */
const lineOf = (accent: string) => `${accent}55`

export const PRESETS: Record<Exclude<ThemeId, 'custom'>, Theme> = {
  holo: {
    id: 'holo', mode: 'dark', bg: '#020509', bg2: '#0c3247', panelA: '#0b2a3a', panelB: '#04111a', line: lineOf('#4fd8ff'),
    text: '#cfefff', title: '#eafaff', muted: '#7fb3c7', accent: '#4fd8ff', accent2: '#ffb547', ok: '#4ade80', err: '#f87171', glow: 1,
  },
  mars: {
    id: 'mars', mode: 'dark', bg: '#0a0303', bg2: '#3a0d0a', panelA: '#3a120d', panelB: '#140504', line: lineOf('#ff5a3c'),
    text: '#ffe6df', title: '#fff3ef', muted: '#c98b7f', accent: '#ff5a3c', accent2: '#ffd166', ok: '#4ade80', err: '#ff8a80', glow: 1,
  },
  terminal: {
    id: 'terminal', mode: 'dark', bg: '#010603', bg2: '#06301a', panelA: '#0a2a17', panelB: '#03110a', line: lineOf('#39ff88'),
    text: '#d8ffe6', title: '#effff4', muted: '#7fc79a', accent: '#39ff88', accent2: '#d4ff4f', ok: '#4ade80', err: '#f87171', glow: 1,
  },
  nebula: {
    id: 'nebula', mode: 'dark', bg: '#07020f', bg2: '#2a0f4a', panelA: '#24103e', panelB: '#0d0518', line: lineOf('#c77dff'),
    text: '#f1e6ff', title: '#faf5ff', muted: '#a98bc9', accent: '#c77dff', accent2: '#ff6ec7', ok: '#4ade80', err: '#f87171', glow: 1,
  },
  day: {
    id: 'day', mode: 'light', bg: '#e9eef5', bg2: '#ffffff', panelA: '#ffffff', panelB: '#f3f6fb', line: lineOf('#1f6feb'),
    text: '#0f1b2d', title: '#0a1424', muted: '#51627a', accent: '#1f6feb', accent2: '#b45309', ok: '#15803d', err: '#dc2626', glow: 0.25,
  },
}

/**
 * Thème Perso : fond et panneaux = l'accent fondu dans le noir (sombre) ou le blanc (clair) ;
 * texte au moins 4.5:1 contre le fond et les panneaux, accents au moins 3:1 contre le fond.
 */
export function customTheme(accent: string, accent2: string, mode: 'dark' | 'light'): Theme {
  const dark = mode === 'dark'
  const base = dark ? '#000000' : '#ffffff'
  const tint = (t: number) => mix(base, accent, t)
  const bg = tint(dark ? 0.03 : 0.08)
  const bg2 = dark ? tint(0.22) : '#ffffff'
  const panelA = dark ? tint(0.18) : '#ffffff'
  const panelB = tint(dark ? 0.08 : 0.04)
  const readable = (c: string, min: number) => ensureContrast(ensureContrast(c, panelA, min), bg, min)
  const text = readable(mix(accent, dark ? '#ffffff' : '#000000', dark ? 0.75 : 0.85), 4.5)
  const title = readable(mix(accent, dark ? '#ffffff' : '#000000', dark ? 0.9 : 0.92), 4.5)
  const muted = readable(mix(text, bg, 0.35), 4.5)
  const c = ensureContrast(accent, bg, 3)
  return {
    id: 'custom', mode, bg, bg2, panelA, panelB, line: lineOf(c), text, title, muted,
    accent: c, accent2: ensureContrast(accent2, bg, 3),
    ok: dark ? '#4ade80' : '#15803d', err: dark ? '#f87171' : '#dc2626', glow: dark ? 1 : 0.25,
  }
}

const validCustom = (c: CustomColors | undefined): c is CustomColors =>
  !!c && parseHex(c.accent) !== null && parseHex(c.accent2) !== null && (c.mode === 'dark' || c.mode === 'light')

/** Thème à appliquer ; Perso sans couleurs valides, ou thème inconnu → Holo. */
export function resolveTheme(a: Appearance): Theme {
  if (a.theme === 'custom') return validCustom(a.custom) ? customTheme(a.custom.accent, a.custom.accent2, a.custom.mode) : PRESETS.holo
  return Object.hasOwn(PRESETS, a.theme) ? PRESETS[a.theme as Exclude<ThemeId, 'custom'>] : PRESETS.holo
}

/** Somme pondérée de couleurs `#rrggbb` (poids de somme 1). */
function blend(parts: [string, number][]): string {
  const out: Rgb = [0, 0, 0]
  for (const [c, w] of parts) {
    const rgb = parseHex(c)!
    for (let i = 0; i < 3; i++) out[i] += rgb[i] * w
  }
  return toHex(out)
}

const SUBTLE_GLOW = 0.35

/** Variables CSS de la page (noms existants de styles.css et leurs alias). */
export function themeVars(t: Theme, effects: Effects): Record<string, string> {
  const full = t.mode === 'light' ? Math.min(t.glow, 0.6) : t.glow
  // Effets discrets : lueurs adoucies (35 % de l'intensité du thème), arrondies au centième.
  const glow = effects === 'subtle' ? Math.round(full * SUBTLE_GLOW * 100) / 100 : full
  return {
    '--bg': t.bg,
    '--bg-glow': t.bg2,
    '--panel-a': t.panelA,
    '--panel-b': t.panelB,
    '--line': t.line,
    '--text': t.text,
    '--title': t.title,
    '--muted': t.muted,
    '--c': t.accent,
    '--c2': t.accent2,
    '--ok': t.ok,
    '--err': t.err,
    '--accent': t.accent,
    '--cyan': t.accent,
    '--warn': t.accent2,
    '--panel': t.panelB,
    '--panel-2': `${t.accent}1a`,
    '--glow': String(glow),
    // Texte en surbrillance (survol, élément actif) : blanc sur fond sombre, titre sur fond clair.
    '--hi': t.mode === 'dark' ? '#ffffff' : t.title,
    ...labelTones(t),
  }
}

/** Opacité de `.gnode.cold.far` (styles.css) : étiquette en veille passée derrière le globe. */
export const COLD_FAR_OPACITY = 0.6
/**
 * Plancher de la couleur vue d'une étiquette en veille derrière le globe : celui de Holo (2.12:1),
 * pour qu'aucun thème ne soit moins lisible que lui sans changer l'apparence de Holo.
 */
export const COLD_FAR_MIN = 2.1

/**
 * Étiquettes des projets (globe, orbites) : mélanges qui redonnent exactement les teintes de Holo,
 * puis un plancher de contraste contre le fond (sans effet sur Holo, qui le passe déjà).
 */
function labelTones(t: Theme): Record<string, string> {
  const cold = ensureContrast(blend([[t.text, 0.12], [t.muted, 0.37], [t.panelA, 0.51]]), t.bg, 3)
  return {
    '--node': ensureContrast(blend([[t.text, 0.49], [t.muted, 0.37], [t.accent, 0.14]]), t.bg, 4.5),
    '--node-sub': ensureContrast(blend([[t.muted, 0.82], [t.accent, 0.07], [t.bg2, 0.11]]), t.bg, 4.5),
    '--node-cold': ensureContrast(cold, t.bg, COLD_FAR_MIN, COLD_FAR_OPACITY),
    // Point décoratif : simple plancher de visibilité.
    '--node-cold-dot': ensureContrast(blend([[t.muted, 0.25], [t.accent, 0.045], [t.panelA, 0.705]]), t.bg, 1.5),
  }
}

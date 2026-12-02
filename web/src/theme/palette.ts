import { ensureContrast, parseHex } from '../../../shared/color'
import { themeVars, type Theme } from '../../../shared/themes'

/** Couleurs du globe 3D, tirées du thème. */
export interface GlobeColors {
  /** Sphère, méridiens et orbites. */
  line: string
  /** Projet chaud et son halo. */
  hot: string
  /** Projets en veille : la teinte de leurs étiquettes (`--node-cold`, dérivée de `muted`), point et nom assortis. */
  cold: string
  /** Remplissage translucide de la sphère. */
  core: string
}

export function globeColors(t: Theme): GlobeColors {
  return { line: t.accent, hot: t.accent2, cold: themeVars(t, 'full')['--node-cold'], core: t.bg2 }
}

/** Couleurs des thèmes de la carte des idées après les deux accents (les 5 premières : celles d'avant les thèmes). */
const EXTRA = ['#4ade80', '#a78bfa', '#f472b6', '#2dd4bf', '#a3e635', '#fb923c', '#60a5fa']
/** Distance RVB sous laquelle une couleur ferait doublon avec un accent (le teal de Holo, à 73 du cyan, reste). */
const MIN_DISTANCE = 70

function distance(a: string, b: string): number {
  const x = parseHex(a)!
  const y = parseHex(b)!
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

/**
 * Couleurs des thèmes de la carte des idées : les deux accents, puis des teintes fixes assez éloignées d'eux,
 * chacune assez contrastée (4.5:1) pour écrire le nom du thème sur `panelB`.
 */
export function categoryColors(t: Theme): string[] {
  const accents = [t.accent, t.accent2]
  const extra = EXTRA.filter((c) => accents.every((a) => distance(a, c) >= MIN_DISTANCE))
  return [...accents, ...extra].map((c) => ensureContrast(c, t.panelB, 4.5))
}

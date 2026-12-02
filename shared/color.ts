/** Couleurs `#rrggbb` : lecture, mélange et contraste WCAG (thèmes, garde-fous de lisibilité). */
export type Rgb = [number, number, number]

const HEX_RE = /^#([0-9a-fA-F]{6})$/

/** `#rrggbb` uniquement (pas de forme courte, pas d'alpha, pas de nom) ; null sinon. */
export function parseHex(s: string): Rgb | null {
  const m = HEX_RE.exec(s)
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function toHex(rgb: Rgb): string {
  return '#' + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')
}

function rgbOf(s: string): Rgb {
  const c = parseHex(s)
  if (!c) throw new Error(`invalid color: ${s}`)
  return c
}

/** Mélange linéaire de `a` vers `b` (t = 0 : a, t = 1 : b). */
export function mix(a: string, b: string, t: number): string {
  const x = rgbOf(a)
  const y = rgbOf(b)
  return toHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as Rgb)
}

function luminance(s: string): number {
  const [r, g, b] = rgbOf(s).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Ratio de contraste WCAG entre deux couleurs (1 à 21). */
export function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/**
 * `fg` éclairci (fond sombre) ou assombri (fond clair) juste assez pour atteindre `min` contre `bg` ;
 * inchangé s'il l'atteint déjà. Au pire, blanc ou noir.
 * `alpha` < 1 : `fg` est affiché à cette opacité sur `bg`, et c'est la couleur vue qui doit atteindre `min`.
 */
export function ensureContrast(fg: string, bg: string, min: number, alpha = 1): string {
  const passes = (c: string) => contrast(alpha < 1 ? mix(bg, c, alpha) : c, bg) >= min
  if (passes(fg)) return fg
  const target = contrast('#ffffff', bg) >= contrast('#000000', bg) ? '#ffffff' : '#000000'
  // Recherche du plus petit mélange vers le blanc ou le noir qui passe le seuil (après arrondi en #rrggbb).
  let lo = 0
  let hi = 1
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2
    if (passes(mix(fg, target, mid))) hi = mid
    else lo = mid
  }
  return mix(fg, target, hi)
}

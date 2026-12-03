/**
 * Mesure et coupe des textes de l'étage, en colonnes : une colonne est un caractère de la police à chasse fixe. Les
 * idéogrammes et les emojis viennent d'une autre police, plus large : ils comptent pour plus d'une colonne.
 */

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const graphemes = (s: string): string[] => Array.from(segmenter.segment(s), (g) => g.segment)

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u
const WIDE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]|[\u{20000}-\u{3FFFD}]/u
const colsOf = (g: string): number => (EMOJI.test(g) ? 2.4 : WIDE.test(g) ? 1.7 : 1)

/** Texte sans accent ni idéogramme : une colonne par caractère. */
const PLAIN = /^[ -~]*$/
/** Largeur d'un texte, en colonnes. */
export const textCols = (s: string): number => (PLAIN.test(s) ? s.length : graphemes(s).reduce((n, g) => n + colsOf(g), 0))

/** Le plus long début de `s` qui tient dans `max` colonnes, sans couper un caractère composé. */
function head(s: string, max: number): string {
  if (PLAIN.test(s)) return s.slice(0, max)
  let n = 0
  let out = ''
  for (const g of graphemes(s)) {
    n += colsOf(g)
    if (n > max) break
    out += g
  }
  return out
}

/** Coupe à `max` colonnes, « … » compris. */
export const ellipsize = (s: string, max: number): string => (textCols(s) <= max ? s : head(s, max - 1) + '…')

/** Remplit des lignes de `cols` colonnes avec des morceaux entiers ; null si l'un d'eux ne tient pas ou s'il faut plus de `max` lignes. */
function lay(pieces: string[], cols: number, max: number): string[] | null {
  const lines = ['']
  for (const p of pieces) {
    const last = lines[lines.length - 1]
    if (textCols((last + p).trimEnd()) <= cols) lines[lines.length - 1] = last + p
    else if (textCols(p.trimEnd()) <= cols && lines.length < max) lines.push(p)
    else return null
  }
  return lines.map((l) => l.trim())
}

/**
 * Texte sur au plus `max` lignes de `cols` colonnes : coupé entre les mots, sinon aussi après - _ . /, sinon où il faut ;
 * « … » s'il ne tient toujours pas.
 */
export function wrapText(s: string, cols: number, max = 2): string[] {
  const fine = s.split(/(?<=[\s\-_./])/)
  const whole = lay(s.split(/(?<=\s)/), cols, max) ?? lay(fine, cols, max)
  if (whole) return whole
  const lines: string[] = []
  let rest = s.trim()
  while (lines.length < max - 1) {
    // Les morceaux qui tiennent ; si le premier est trop long, autant de caractères que possible.
    let line = ''
    for (const p of rest.split(/(?<=[\s\-_./])/)) {
      if (textCols((line + p).trimEnd()) > cols) break
      line += p
    }
    line ||= head(rest, cols)
    lines.push(line.trim())
    rest = rest.slice(line.length).trim()
  }
  return [...lines, ellipsize(rest, cols)]
}

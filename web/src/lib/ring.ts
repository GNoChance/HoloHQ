/** Arc de la jauge circulaire : longueur tracée (dash) et longueur restante (gap), bornée à 100 %. */
export function ringArc(closed: number, total: number, r: number): { dash: number; gap: number } {
  const circ = 2 * Math.PI * r
  if (total <= 0) return { dash: 0, gap: circ }
  const ratio = Math.min(1, Math.max(0, closed / total))
  return { dash: circ * ratio, gap: circ * (1 - ratio) }
}

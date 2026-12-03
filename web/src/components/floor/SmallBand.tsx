import type { KeyboardEvent } from 'react'
import { useT } from '../../i18n/I18n'
import { ellipsize, type SceneZone } from '../../lib/floorScene'

/** Bande des petits projets : largeur d'une colonne (nom de `NAME_MAX` caractères), hauteur d'une rangée, marge du haut. */
const COL_W = 170
const ROW_H = 28
const TOP = 26
const NAME_MAX = 20
const PAD = 16

/** Entrée ou Espace activent un élément SVG à rôle de bouton. */
export const press = (fn: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    fn()
  }
}

/** Colonnes et hauteur de la bande pour `count` projets sur une largeur `width` (0 sans projet). */
export function bandSize(count: number, width: number): { cols: number; height: number } {
  const cols = Math.max(3, Math.floor(width / COL_W))
  return { cols, height: count ? TOP + Math.ceil(count / cols) * ROW_H : 0 }
}

/**
 * Bande commune aux trois rendus : un nom cliquable par petit projet (sans personnage), sous un trait,
 * de `x0` à `x1` à partir de `y`.
 */
export function SmallBand({ zones, x0, x1, y, onZone }: { zones: SceneZone[]; x0: number; x1: number; y: number; onZone: (projectId: string) => void }) {
  const t = useT()
  if (zones.length === 0) return null
  const { cols } = bandSize(zones.length, x1 - x0)
  const colW = (x1 - x0 - 2 * PAD) / cols
  return (
    <g className="floor-band">
      <line className="floor-band-line" x1={x0 + PAD} x2={x1 - PAD} y1={y + 2} y2={y + 2} />
      {zones.map((z, i) => {
        const name = z.name ?? t('floor.outside')
        const open = () => onZone(z.id)
        return (
          <g key={z.id} className="floor-small link" role="button" tabIndex={0} aria-label={name} onClick={open} onKeyDown={press(open)}>
            <text x={x0 + PAD + (i % cols) * colW} y={y + TOP + Math.floor(i / cols) * ROW_H}>
              {ellipsize(name, NAME_MAX)}
            </text>
          </g>
        )
      })}
    </g>
  )
}

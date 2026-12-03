import type { CSSProperties } from 'react'
import { useT } from '../../i18n/I18n'
import { ISLAND_HEAD, cafeFurniture, cafeMachine, islandFurniture, type Box, type Island } from '../../lib/floorOpenspace'
import { OUTSIDE, ellipsize, type SceneZone } from '../../lib/floorScene'
import { press } from './SmallBand'
import { Furniture } from './TowerParts'

/** Nom d'un îlot : au plus tant de caractères (le compte tient à droite). */
const NAME_MAX = 22
const NO_SCREEN = new Set<number>()

/**
 * Un îlot vu de haut : son tapis bordé de la couleur du projet (allumé si quelqu'un y travaille), le bandeau du nom avec le
 * nombre d'agents et « +N », et ses six postes (écran allumé quand son agent travaille, `on` : places au travail). Tout
 * l'îlot est cliquable (page du projet), sauf « hors projet » ; les agents passent devant.
 */
export function IslandRug({ island, zone, tone, on, onZone }: { island: Island; zone: SceneZone; tone: string; on: Set<number>; onZone: (id: string) => void }) {
  const t = useT()
  const { x, y, w, h } = island
  const live = zone.agents.filter((a) => !a.leaving)
  const lit = live.some((a) => a.state === 'working')
  const name = zone.name ?? t('floor.outside')
  const count = t('floor.agents', { count: live.length + zone.overflow })
  const open = zone.id === OUTSIDE ? undefined : () => onZone(zone.id)
  return (
    <g
      className={`floor-island${lit ? ' lit' : ''}${open ? ' link' : ''}`}
      style={{ '--tone': `var(${tone})` } as CSSProperties}
      role={open ? 'button' : undefined}
      tabIndex={open ? 0 : undefined}
      aria-label={open ? `${name} · ${count}` : undefined}
      onClick={open}
      onKeyDown={open && press(open)}
    >
      <rect className="floor-island-rug" x={x} y={y} width={w} height={h} rx={12} />
      <rect className="floor-island-head" x={x} y={y} width={w} height={ISLAND_HEAD} rx={12} />
      <text className="floor-island-name" x={x + 14} y={y + 20}>{ellipsize(name, NAME_MAX)}</text>
      <text className="floor-island-count" x={x + w - 14} y={y + 20} textAnchor="end">
        {count}
        {zone.overflow > 0 && <tspan className="floor-more"> {t('floor.more', { count: zone.overflow })}</tspan>}
      </text>
      <Furniture parts={islandFurniture(island)} on={on} />
    </g>
  )
}

/**
 * Le coin café : son tapis arrondi, son nom suivi de « +N au repos » s'il est plein (texte lu tel quel), sa machine qui
 * fume sur son petit comptoir, tabourets et tables.
 */
export function Cafe({ box, more }: { box: Box; more: number }) {
  const t = useT()
  const { x, y, w, h } = box
  const m = cafeMachine(box)
  return (
    <g className="floor-cafe">
      <rect className="floor-cafe-rug" x={x} y={y} width={w} height={h} rx={24} />
      <text className="floor-cafe-name" x={x + 16} y={y + 20}>
        {t('floor.cafe')}
        {more > 0 && <tspan className="floor-more" dx={10}>{t('floor.cafeMore', { count: more })}</tspan>}
      </text>
      <g className="floor-steam" aria-hidden>
        {[4, 9, 14].map((dx, i) => (
          <path key={dx} d={`M${m.x + dx} ${m.y - 1} q-3 -4 0 -8`} style={{ animationDelay: `${i * 0.5}s` }} />
        ))}
      </g>
      <Furniture parts={cafeFurniture(box)} on={NO_SCREEN} />
    </g>
  )
}

import { useId, useRef } from 'react'
import { useT, type T } from '../../i18n/I18n'
import { bubbleWidth, placeBubbles, type BubbleSpot } from '../../lib/floorFigures'
import { DESK_DOOR, ROW_DEPTH, TOWER_LABEL_W, assignPlaces, floorLine, layoutTower, partRect, towerAgents, towerFurniture, towerRoom, type Occupant, type Places, type TowerFloor } from '../../lib/floorTower'
import { OUTSIDE, bubbleText, ellipsize, type SceneAgent, type SceneZone } from '../../lib/floorScene'
import type { FloorViewProps } from './FloorPage'
import { SmallBand, bandSize, press } from './SmallBand'
import { Furniture, Roof } from './TowerParts'
import { PlacedAgent, useWalkers } from './Walk'

/** Largeur du viewBox (la hauteur suit les étages) ; toit au-dessus du premier étage ; sol sous le dernier. */
const W = 960
const ROOF = 58
const GROUND = 16
/** Nom d'un étage : au plus tant de caractères (colonne des noms). */
const NAME_MAX = 15

/**
 * L'immeuble vu en coupe : un étage par grande zone, par nom de projet, « hors projet » au rez-de-chaussée, tous de la
 * même hauteur. Un étage est allumé si au moins un agent y travaille. Chaque agent garde sa place tant qu'il est là (et
 * pendant sa sortie) : assis à son poste (en fonction), debout à côté (attend ta réponse), au canapé (au repos). Un
 * sous-agent qui apparaît en fonction sort de la porte et marche jusqu'à son poste, une seule fois : on retient les
 * identifiants déjà vus. La page défile si l'immeuble est haut.
 */
export function TowerView({ scene, still, selected, onAgent, onZone }: FloorViewProps) {
  const t = useT()
  const glow = useId()
  const big = scene.zones.filter((z) => z.big)
  const small = scene.zones.filter((z) => !z.big)

  // Places tenues par zone : d'un relevé à l'autre, personne ne change de place sans raison.
  const held = useRef(new Map<string, Places>())
  const places = new Map(big.map((z) => [z.id, assignPlaces(z.agents, held.current.get(z.id))]))
  held.current = places

  const floors = layoutTower(big, W, places)
  const zoneOf = new Map(big.map((z) => [z.id, z]))
  const bottom = floors.length ? floors[floors.length - 1].y + floors[floors.length - 1].h : 0
  const total = bottom + GROUND + bandSize(small.length, W).height

  // Un sous-agent qui apparaît en fonction arrive à pied depuis la porte, une seule fois.
  const all = big.flatMap((z) => z.agents.filter((a) => !a.leaving))
  const { walking, walked } = useWalkers(all, still, (a) => a.kind === 'subagent' && a.state === 'working')

  // Ordre de dessin fixe (par identifiant) : un nœud déplacé dans le DOM rejouerait l'animation d'arrivée de ses agents.
  const plans = [...floors].sort((a, b) => (a.id < b.id ? -1 : 1)).map((f) => planOf(f, zoneOf.get(f.id)!, places.get(f.id)!, t))
  return (
    <svg
      className="floor-scene floor-tower"
      viewBox={`0 ${-ROOF} ${W} ${total + ROOF}`}
      preserveAspectRatio="xMidYMin meet"
      role="group"
      aria-label={t('floor.title')}
    >
      <defs>
        <linearGradient id={glow} x1="0" x2="0" y1="0" y2="1">
          <stop className="floor-glow-stop" offset="0" stopOpacity="0.22" />
          <stop className="floor-glow-stop" offset="1" stopOpacity="0" />
        </linearGradient>
      </defs>
      <Roof w={W} top={-ROOF} label={t('floor.station')} />
      {plans.map((p) => (
        <Storey key={p.floor.id} floor={p.floor} zone={zoneOf.get(p.floor.id)!} glow={glow} occupants={p.occupants} onZone={onZone} />
      ))}
      <line className="floor-ground" x1={0} x2={W} y1={bottom} y2={bottom} />
      {/* Les agents par-dessus tous les étages, dans un ordre fixe (par identifiant) : rien ne remonte dans le DOM, rien ne se rejoue. */}
      {plans.map((p) => (
        <g key={p.floor.id} className="floor-occupants">
          {p.drawn.map(({ a, o, bubble }) => (
            <PlacedAgent
              key={a.id}
              agent={a}
              at={o}
              from={walking(a) ? { x: DESK_DOOR - o.feet.x, y: floorLine(p.floor) - o.row * ROW_DEPTH - o.feet.y } : undefined}
              onWalked={walked(a.id)}
              still={still}
              selected={selected === a.id}
              onAgent={onAgent}
              room={towerRoom(o.feet.x, W)}
              bubble={bubble}
            />
          ))}
        </g>
      ))}
      <SmallBand zones={small} x0={0} x1={W} y={bottom + GROUND} onZone={onZone} />
    </svg>
  )
}

/** Agents d'un étage à leur place (ceux qui partent compris), triés par identifiant, avec leur bulle qui ne couvre personne. */
function planOf(floor: TowerFloor, zone: SceneZone, seats: Places, t: T) {
  const occupants = towerAgents(zone.agents, floor, seats)
  const byId = new Map(zone.agents.map((a) => [a.id, a]))
  const widths = new Map<string, { w: number; room: { left: number; right: number } }>()
  for (const o of occupants) {
    const text = o.pose === 'desk' ? bubbleText(byId.get(o.id)!, t) : null
    if (text) widths.set(o.id, { w: bubbleWidth(text), room: towerRoom(o.feet.x, W) })
  }
  // Ni sur un personnage, ni sur une étiquette, ni sur un meuble.
  const bubbles = placeBubbles(occupants, widths, towerFurniture(floor).map(partRect))
  const drawn: { a: SceneAgent; o: Occupant; bubble?: BubbleSpot }[] = occupants
    .map((o) => ({ a: byId.get(o.id)!, o, bubble: bubbles.get(o.id) }))
    .sort((p, q) => (p.a.id < q.a.id ? -1 : 1))
  return { floor, occupants, drawn }
}

/**
 * Un étage : la pièce (allumée si quelqu'un travaille), le sol en profondeur, la dalle (où courent les étiquettes), la
 * colonne du nom avec la porte, les postes et le canapé. Tout l'étage est cliquable (page du projet), sauf « hors projet » ;
 * les agents passent devant.
 */
function Storey({ floor, zone, glow, occupants, onZone }: { floor: TowerFloor; zone: SceneZone; glow: string; occupants: Occupant[]; onZone: (id: string) => void }) {
  const t = useT()
  const { y, h } = floor
  const fy = floorLine(floor)
  const live = zone.agents.filter((a) => !a.leaving)
  const lit = live.some((a) => a.state === 'working')
  const name = zone.name ?? t('floor.outside')
  const open = zone.id === OUTSIDE ? undefined : () => onZone(zone.id)
  const on = new Set(occupants.filter((o) => o.pose === 'desk').map((o) => o.place))
  return (
    <g
      className={`floor-storey${lit ? ' lit' : ''}${open ? ' link' : ''}`}
      role={open ? 'button' : undefined}
      tabIndex={open ? 0 : undefined}
      aria-label={open ? name : undefined}
      onClick={open}
      onKeyDown={open && press(open)}
    >
      <rect className="floor-storey-room" x={TOWER_LABEL_W} y={y} width={W - TOWER_LABEL_W - 4} height={h} />
      {lit && <rect x={TOWER_LABEL_W} y={y} width={W - TOWER_LABEL_W - 4} height={h} fill={`url(#${glow})`} pointerEvents="none" />}
      <rect className="floor-storey-plane" x={TOWER_LABEL_W} y={fy - ROW_DEPTH} width={W - TOWER_LABEL_W - 4} height={ROW_DEPTH} />
      <line className="floor-storey-edge" x1={TOWER_LABEL_W} x2={W - 4} y1={fy - ROW_DEPTH} y2={fy - ROW_DEPTH} />
      <rect className="floor-storey-slab" x={4} y={fy} width={W - 8} height={y + h - fy} />
      <line className="floor-storey-edge" x1={4} x2={W - 4} y1={fy} y2={fy} />
      <rect className="floor-storey-label" x={4} y={y} width={TOWER_LABEL_W - 4} height={fy - y} />
      <text className="floor-storey-name" x={14} y={y + 22}>{ellipsize(name, NAME_MAX)}</text>
      <text className="floor-storey-count" x={14} y={y + 38}>{t('floor.agents', { count: live.length + zone.overflow })}</text>
      {zone.overflow > 0 && <text className="floor-more" x={14} y={y + 56}>{t('floor.more', { count: zone.overflow })}</text>}
      <Furniture parts={towerFurniture(floor)} on={on} />
    </g>
  )
}


import { useId, useRef } from 'react'
import { useT, type T } from '../../i18n/I18n'
import { bubbleWidth, placeBubbles, type BubbleSpot } from '../../lib/floorFigures'
import {
  CAFE_PLAN, OPEN_PLAN, boxRoom, cafeAgents, cafeDoor, islandAgents, islandFurniture, layoutOpenspace, zoneTone, type Island,
} from '../../lib/floorOpenspace'
import { bubbleText, type SceneAgent, type SceneZone } from '../../lib/floorScene'
import { assignPlaces, partRect, type Occupant, type Places } from '../../lib/floorTower'
import { useSceneWidth } from '../../lib/useSceneWidth'
import type { FloorViewProps } from './FloorPage'
import { Cafe, IslandRug } from './OpenspaceParts'
import { SmallBand, bandSize } from './SmallBand'
import { PlacedAgent, useWalkers } from './Walk'

interface Drawn { a: SceneAgent; o: Occupant; room: { left: number; right: number }; bubble?: BubbleSpot; trim?: string }

/**
 * L'open-space vu de haut : un îlot par grande zone (par nom de projet, « hors projet » en dernier), autant par rangée que
 * la largeur en tient (2 à 4), et le coin café en bas à droite. Chaque agent garde sa place tant qu'il est là (et pendant sa
 * sortie) : assis à son poste (en fonction), debout devant (attend ta réponse), ou au café, liseré de la couleur de son
 * projet (au repos). Un sous-agent qui apparaît marche du café jusqu'à son poste, une seule fois. La page défile si la
 * salle est haute.
 */
export function OpenspaceView({ scene, still, selected, onAgent, onZone }: FloorViewProps) {
  const t = useT()
  const grid = useId()
  const svg = useRef<SVGSVGElement>(null)
  // Le nombre d'îlots par rangée suit la largeur de la page.
  const width = useSceneWidth(svg)

  const big = scene.zones.filter((z) => z.big)
  const small = scene.zones.filter((z) => !z.big)
  const room = layoutOpenspace(big, width, 0)
  const islandOf = new Map(room.islands.map((b) => [b.id, b]))

  // Places tenues d'un relevé à l'autre : postes par îlot, sièges du café pour tous les agents au repos.
  const held = useRef(new Map<string, Places>())
  const places = new Map(big.map((z) => [z.id, assignPlaces(z.agents, held.current.get(z.id), OPEN_PLAN)]))
  held.current = places
  const resting = big.flatMap((z) => z.agents.filter((a) => a.state === 'resting'))
  const heldSeats = useRef<Places>(new Map())
  const seats = assignPlaces(resting, heldSeats.current, CAFE_PLAN)
  heldSeats.current = seats
  const homeOf = new Map(big.flatMap((z) => z.agents.map((a) => [a.id, z.id] as const)))

  // Un sous-agent qui apparaît à son poste arrive à pied du café, une seule fois.
  const all = big.flatMap((z) => z.agents.filter((a) => !a.leaving))
  const { walking, walked } = useWalkers(all, still, (a) => a.kind === 'subagent' && a.state !== 'resting')
  const door = cafeDoor(room.cafe)

  // Tous les agents dans un seul groupe, triés par identifiant : passer d'un îlot au café ne recrée pas le nœud (rien ne se rejoue).
  const drawn: Drawn[] = [
    ...big.flatMap((z) => islandPlan(z, islandOf.get(z.id)!, places.get(z.id)!, t)),
    ...cafeAgents(resting, room.cafe, seats).map((o) => ({ a: resting.find((a) => a.id === o.id)!, o, room: boxRoom(o.feet.x, room.cafe), trim: zoneTone(homeOf.get(o.id)!) })),
  ].sort((p, q) => (p.a.id < q.a.id ? -1 : 1))
  const cafeMore = resting.filter((a) => !a.leaving && !seats.has(a.id)).length
  const band = bandSize(small.length, room.w).height

  return (
    <svg
      ref={svg}
      className="floor-scene floor-openspace"
      viewBox={`0 0 ${room.w} ${room.h + band}`}
      preserveAspectRatio="xMidYMin meet"
      role="group"
      aria-label={t('floor.title')}
    >
      <defs>
        <pattern id={grid} width={28} height={28} patternUnits="userSpaceOnUse">
          <path className="floor-os-grid" d="M28 0H0V28" />
        </pattern>
      </defs>
      <rect className="floor-os-floor" x={0} y={0} width={room.w} height={room.h} rx={8} />
      <rect x={0} y={0} width={room.w} height={room.h} rx={8} fill={`url(#${grid})`} pointerEvents="none" />
      {[...big].sort((a, b) => (a.id < b.id ? -1 : 1)).map((z) => (
        <IslandRug key={z.id} island={islandOf.get(z.id)!} zone={z} tone={zoneTone(z.id)} on={deskOn(z, places.get(z.id)!)} onZone={onZone} />
      ))}
      <Cafe box={room.cafe} more={cafeMore} />
      {/* Les agents par-dessus les îlots et le café. */}
      <g className="floor-occupants">
        {drawn.map(({ a, o, room: r, bubble, trim }) => (
          <PlacedAgent
            key={a.id}
            agent={a}
            at={o}
            from={walking(a) && o.pose !== 'sofa' ? { x: door.x - o.feet.x, y: door.y - o.feet.y } : undefined}
            walkClass="floor-walk floor-stroll"
            onWalked={walked(a.id)}
            still={still}
            selected={selected === a.id}
            onAgent={onAgent}
            room={r}
            bubble={bubble}
            trim={trim}
          />
        ))}
      </g>
      <SmallBand zones={small} x0={0} x1={room.w} y={room.h} onZone={onZone} />
    </svg>
  )
}

/** Agents d'un îlot à leur poste (ceux qui partent compris), avec leur bulle qui ne couvre ni personne ni meuble et reste dans l'îlot. */
function islandPlan(zone: SceneZone, island: Island, seats: Places, t: T): Drawn[] {
  const occupants = islandAgents(zone.agents, island, seats)
  const byId = new Map(zone.agents.map((a) => [a.id, a]))
  const room = (o: Occupant) => boxRoom(o.feet.x, island)
  const widths = new Map<string, { w: number; room: { left: number; right: number } }>()
  for (const o of occupants) {
    const text = o.pose === 'desk' ? bubbleText(byId.get(o.id)!, t) : null
    if (text) widths.set(o.id, { w: bubbleWidth(text), room: room(o) })
  }
  const bubbles = placeBubbles(occupants, widths, islandFurniture(island).map(partRect))
  return occupants.map((o) => ({ a: byId.get(o.id)!, o, room: room(o), bubble: bubbles.get(o.id) }))
}

/** Postes dont l'écran est allumé : ceux d'un agent en fonction. */
function deskOn(zone: SceneZone, seats: Places): Set<number> {
  return new Set(zone.agents.filter((a) => a.state === 'working' && seats.has(a.id)).map((a) => seats.get(a.id)!.place))
}

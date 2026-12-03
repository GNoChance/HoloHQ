import { useRef } from 'react'
import { useT } from '../../i18n/I18n'
import { FIGURE_SCALE } from '../../lib/floorFigures'
import { GLOW_R, PLANET_PLAN, RING_GAP, STATION_R, assignSlots, layoutPlanets, planetAgents, planetCols, planetLabel, type PlanetRoom, type PlanetSpot, type Slots } from '../../lib/floorPlanets'
import { OUTSIDE, bubbleText, type SceneZone } from '../../lib/floorScene'
import { assignPlaces, type Places } from '../../lib/floorTower'
import { hashId } from '../../lib/orbits'
import { useSceneWidth } from '../../lib/useSceneWidth'
import { AgentFigure } from './AgentFigure'
import type { FloorViewProps } from './FloorPage'
import { SmallBand, bandSize, press } from './SmallBand'

/** Ciel fixe : positions tirées d'une empreinte (en part de la salle), identiques à chaque rendu. */
const STARS = Array.from({ length: 70 }, (_, i) => {
  const h = hashId(`star-${i}`)
  return { x: (h % 997) / 997, y: ((h >>> 10) % 991) / 991, r: 0.6 + (h % 3) * 0.35, delay: `${(h % 7) * 0.6}s` }
})

/**
 * Système de planètes : chaque grande zone est une planète autour de la station, dans une case qu'elle garde tant qu'elle est
 * là. Ses agents sont debout autour d'elle, chacun à sa place ; un changement d'état ne déplace que lui. Seul l'anneau tourne.
 * La page défile si le système est haut.
 */
export function PlanetsView({ scene, still, selected, onAgent, onZone }: FloorViewProps) {
  const t = useT()
  const svg = useRef<SVGSVGElement>(null)
  const width = useSceneWidth(svg)
  const big = scene.zones.filter((z) => z.big)
  const small = scene.zones.filter((z) => !z.big)

  // Cases et places tenues d'un relevé à l'autre ; un autre nombre de colonnes (page redimensionnée) refait la grille.
  const cols = planetCols(width)
  const grid = useRef<{ cols: number; slots: Slots }>({ cols, slots: new Map() })
  const slots = assignSlots(big, grid.current.cols === cols ? grid.current.slots : new Map(), cols)
  grid.current = { cols, slots }
  const held = useRef(new Map<string, Places>())
  const places = new Map(big.map((z) => [z.id, assignPlaces(z.agents, held.current.get(z.id), PLANET_PLAN)]))
  held.current = places

  const room = layoutPlanets(big, width, slots)
  const zoneOf = new Map(big.map((z) => [z.id, z]))
  // Ordre de dessin fixe (par identifiant) : un nœud déplacé dans le DOM rejouerait l'animation d'arrivée de ses agents.
  const planets = [...room.planets].sort((a, b) => (a.id < b.id ? -1 : 1))

  return (
    <svg
      ref={svg}
      className="floor-scene floor-planets"
      viewBox={`0 0 ${room.w} ${room.h + bandSize(small.length, room.w).height}`}
      preserveAspectRatio="xMidYMin meet"
      role="group"
      aria-label={t('floor.title')}
    >
      <g className="floor-stars" aria-hidden>
        {STARS.map((s, i) => (
          <circle key={i} cx={s.x * room.w} cy={s.y * room.h} r={s.r} style={{ animationDelay: s.delay }} />
        ))}
      </g>
      <Station room={room} />
      {planets.map((p) => (
        <Planet key={p.id} spot={p} zone={zoneOf.get(p.id)!} onZone={onZone} />
      ))}
      {planets.map((p) => {
        const byId = new Map(zoneOf.get(p.id)!.agents.map((a) => [a.id, a]))
        const sats = planetAgents([...byId.values()], p, places.get(p.id)!, (a) => bubbleText(a, t))
        return (
          <g key={p.id} className="floor-moons">
            {sats.sort((a, b) => (a.id < b.id ? -1 : 1)).map((s) => (
              <g key={s.id} transform={`translate(${s.feet.x} ${s.feet.y}) scale(${FIGURE_SCALE})`}>
                <AgentFigure
                  agent={byId.get(s.id)!}
                  still={still}
                  selected={selected === s.id}
                  onClick={() => onAgent(s.id)}
                  bubbleRoom={s.room}
                  bubbleAt={s.bubble}
                  lines={s.lines}
                  tagDrop={s.tagDrop / FIGURE_SCALE}
                />
              </g>
            ))}
          </g>
        )
      })}
      <SmallBand zones={small} x0={0} x1={room.w} y={room.h} onZone={onZone} />
    </svg>
  )
}

/** La station au centre, et les orbites qui passent par ses planètes. */
function Station({ room: { planets, station } }: { room: PlanetRoom }) {
  const t = useT()
  const orbits = new Set(planets.map((p) => Math.round(Math.hypot(p.x - station.x, p.y - station.y))))
  return (
    <g transform={`translate(${station.x} ${station.y})`} aria-hidden>
      <g className="floor-rings">
        {[...orbits].map((r) => (
          <circle key={r} r={r} />
        ))}
      </g>
      <g className="floor-station">
        <circle className="floor-station-pulse" r={STATION_R + 7} />
        <circle className="floor-station-core" r={STATION_R} />
        <text y={5} textAnchor="middle">{t('floor.station')}</text>
      </g>
    </g>
  )
}

/** Une planète : sa lueur, son anneau qui tourne, son corps, son nom et « +N » ; cliquable, sauf « hors projet ». */
function Planet({ spot, zone, onZone }: { spot: PlanetSpot; zone: SceneZone; onZone: (id: string) => void }) {
  const t = useT()
  const { x, y, r } = spot
  const name = zone.name ?? t('floor.outside')
  const more = zone.overflow > 0 ? t('floor.more', { count: zone.overflow }) : ''
  const label = planetLabel(spot, name, more)
  const open = zone.id === OUTSIDE ? undefined : () => onZone(zone.id)
  const busy = zone.agents.length > 0
  return (
    <g
      className={`floor-planet${busy ? ' busy' : ''}${open ? ' link' : ''}`}
      role={open ? 'button' : undefined}
      tabIndex={open ? 0 : undefined}
      aria-label={open ? name : undefined}
      onClick={open}
      onKeyDown={open && press(open)}
    >
      <g transform={`translate(${x} ${y})`}>
        {busy && <circle className="floor-planet-halo" r={GLOW_R} />}
        {busy && <circle className="floor-orbit-path" r={r + RING_GAP} />}
        <circle className="floor-planet-body" r={r} />
        <path className="floor-planet-glint" d={`M${-r * 0.72} ${-r * 0.2} A${r * 0.76} ${r * 0.76} 0 0 1 ${-r * 0.2} ${-r * 0.72}`} />
      </g>
      <text className="floor-planet-name" x={x} y={label.y} textAnchor="middle">
        {label.name}
        {more && <tspan className="floor-more" dx={7}>{more}</tspan>}
      </text>
    </g>
  )
}

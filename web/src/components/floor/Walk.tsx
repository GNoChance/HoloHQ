import { useRef, type AnimationEvent, type CSSProperties } from 'react'
import { FIGURE_SCALE, type BubbleSpot, type Placed, type Point } from '../../lib/floorFigures'
import type { SceneAgent } from '../../lib/floorScene'
import { AgentFigure } from './AgentFigure'

/**
 * Arrivées à pied, communes aux rendus : jamais au premier affichage, une seule fois par identifiant (ni au relevé suivant,
 * ni à un changement d'état) ; oubliées à la fin de la marche, et en pose fixe (sinon elles se joueraient au retour des
 * effets). `agents` : les agents présents ; `walks` : ceux d'entre eux qui, nouveaux, arrivent à pied.
 */
export function useWalkers(agents: SceneAgent[], still: boolean, walks: (a: SceneAgent) => boolean) {
  const seen = useRef<Set<string> | null>(null)
  const walkers = useRef(new Set<string>())
  if (seen.current === null) seen.current = new Set(agents.map((a) => a.id))
  if (still) walkers.current.clear()
  for (const a of agents)
    if (!seen.current.has(a.id)) {
      seen.current.add(a.id)
      if (walks(a) && !still) walkers.current.add(a.id)
    }
  return {
    walking: (a: SceneAgent) => walkers.current.has(a.id) && !a.leaving,
    walked: (id: string) => (e: AnimationEvent) => {
      if (e.target === e.currentTarget) walkers.current.delete(id)
    },
  }
}

/**
 * Un agent à sa place (pieds en `at.feet`, repère du viewBox). En marche (`from` : décalage du point de départ), il part de
 * là et rejoint sa place (`walkClass` : l'animation) ; la structure reste la même, marche ou non (rien ne se rejoue).
 */
export function PlacedAgent({ agent, at, from, walkClass = 'floor-walk', onWalked, still, selected, onAgent, room, bubble, trim }: {
  agent: SceneAgent
  at: Placed
  from?: Point
  walkClass?: string
  onWalked?: (e: AnimationEvent) => void
  still: boolean
  selected: boolean
  onAgent: (id: string) => void
  room?: { left: number; right: number }
  bubble?: BubbleSpot
  trim?: string
}) {
  const style = from ? ({ '--walk-x': `${from.x}px`, '--walk-y': `${from.y}px` } as CSSProperties) : undefined
  return (
    <g transform={`translate(${at.feet.x} ${at.feet.y})`}>
      <g className={from ? walkClass : undefined} style={style} onAnimationEnd={from ? onWalked : undefined}>
        <g transform={`scale(${FIGURE_SCALE})`}>
          <AgentFigure
            agent={agent}
            still={still}
            selected={selected}
            onClick={() => onAgent(agent.id)}
            bubbleRoom={room}
            bubbleAt={bubble}
            tagSide={at.tagSide}
            tagDrop={(at.tagDrop ?? 0) / FIGURE_SCALE}
            trim={trim}
          />
        </g>
      </g>
    </g>
  )
}

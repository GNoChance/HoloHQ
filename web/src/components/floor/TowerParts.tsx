import type { Part } from '../../lib/floorTower'

/**
 * Mobilier de l'immeuble, dessiné d'après sa géométrie (`towerFurniture`, la même que celle des tests) : couleurs par
 * classes CSS (variables du thème). L'écran d'un poste est allumé quand son agent y travaille (`on` : places au travail).
 */
export function Furniture({ parts, on }: { parts: Part[]; on: Set<number> }) {
  return (
    <g className="floor-furniture" aria-hidden>
      {parts.map((p, i) => (
        <rect
          key={i}
          className={p.cls === 'floor-screen' && on.has(p.place) ? 'floor-screen on' : p.cls}
          x={p.x}
          y={p.y}
          width={p.w}
          height={p.h}
          rx={p.rx}
        />
      ))}
    </g>
  )
}

/** Le toit : une dalle, une enseigne et une antenne dont la lampe clignote. */
export function Roof({ w, top, label }: { w: number; top: number; label: string }) {
  return (
    <g className="floor-roof" aria-hidden>
      <rect className="floor-roof-slab" x={2} y={-10} width={w - 4} height={10} />
      <rect className="floor-roof-sign" x={20} y={top + 18} width={96} height={26} rx={2} />
      <text className="floor-roof-text" x={68} y={top + 36} textAnchor="middle">{label}</text>
      <line className="floor-roof-mast" x1={w - 70} x2={w - 70} y1={-10} y2={top + 14} />
      <line className="floor-roof-mast" x1={w - 86} x2={w - 54} y1={top + 30} y2={top + 30} />
      <circle className="floor-roof-light" cx={w - 70} cy={top + 10} r={4} />
    </g>
  )
}

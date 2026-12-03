import type { CSSProperties, KeyboardEvent, ReactElement } from 'react'
import { useT } from '../../i18n/I18n'
import { hashId } from '../../lib/orbits'
import { BUBBLE_PAD, FIGURE, TAG_INSET, bubbleHeight, bubbleTextWidth, bubbleWidth, shiftInto, shiftSpan, tagSpan, tagTextWidth, tagWidth } from '../../lib/floorFigures'
import { ROLE_TONES, bubbleText, roleTone, tagText, type SceneAgent } from '../../lib/floorScene'
import { AGENT_CARD_ID } from './AgentCard'

/**
 * Un agent dessiné en SVG, pieds en (0, 0) : tête et corps à la teinte de son rôle.
 * En fonction : il tape et une bulle dit ce qu'il fait ; attend ta réponse : pastille « ! » ; au repos : des « z ».
 * Un sous-agent porte sous ses pieds l'étiquette « rôle · modèle » (noms courts), qui part vers `tagSide` (0 : centrée).
 * Il entre en scène par une courte animation ; en sortie (`agent.leaving`), il s'efface et ne se clique plus.
 * Le parent le place avec un `<g transform>` ; `data-agent-id` sert d'ancre à la fiche.
 * `bubbleRoom` : place libre à gauche et à droite des pieds (dans le repère du personnage) ; la bulle et l'étiquette
 * s'y décalent pour rester dans le cadre, la pointe de la bulle reste au-dessus de la tête.
 * `bubbleAt` : place calculée de la bulle (décalage, levée ; pose fixe, pour ne couvrir personne) ; levée, une tige la relie à la tête.
 * `lines` : lignes du texte de la bulle, déjà coupé (sinon, une seule ligne) ; la bulle grandit vers le haut.
 * `tagDrop` : l'étiquette descend d'autant (repère du personnage), sur une ligne à part ; le cadre de sélection reste sur la silhouette.
 * `trim` : variable CSS d'une teinte ; tête et corps en prennent un liseré (au café, la couleur de son projet).
 */
export function AgentFigure({ agent, still, selected, onClick, bubbleRoom, bubbleAt, lines, tagSide = 0, tagDrop = 0, trim }: {
  agent: SceneAgent
  still: boolean
  selected: boolean
  onClick: () => void
  bubbleRoom?: { left: number; right: number }
  bubbleAt?: { dx: number; lift: number }
  lines?: string[]
  tagSide?: -1 | 0 | 1
  tagDrop?: number
  trim?: string
}): ReactElement {
  const t = useT()
  const label = agent.label ?? t('floor.untitled')
  const tone = `var(${ROLE_TONES[roleTone(agent.role)]})`
  const said = bubbleText(agent, t)
  const bubble = lines ?? (said ? [said] : [])
  const bw = Math.max(0, ...bubble.map(bubbleWidth))
  const bh = bubbleHeight(bubble.length)
  // La pointe reste dans la bulle, au plus près de la tête.
  const dx = bubbleAt ? bubbleAt.dx : shiftInto(bw, bubbleRoom)
  const bubbleLift = bubbleAt?.lift ?? 0
  const tip = bw / 2 + Math.max(-bw / 2 + 8, Math.min(bw / 2 - 8, -dx))
  const by = -(FIGURE.bubbleTop - FIGURE.bubbleH + bubbleLift + bh)
  // Décalage propre à chaque agent : ils ne tapent pas tous en même temps.
  const delay = `${(hashId(agent.id) % 5) * 0.12}s`
  // Comme un vrai bouton : Entrée agit à l'appui, Espace au relâché (sinon le relâché tomberait sur le bouton de la fiche, qui prend le focus).
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') e.preventDefault()
    if (e.key === 'Enter') onClick()
  }
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === ' ') onClick()
  }
  const small = agent.kind === 'subagent'
  const tag = small ? tagText(agent, t) : ''
  const span = tagSpan(tagWidth(tag), tagSide)
  const tagX = (tagSide > 0 ? -TAG_INSET : tagSide < 0 ? TAG_INSET : 0) + (tag ? shiftSpan(span.left, span.right, bubbleRoom) : 0)
  const top = bubble.length ? by : -50
  const bottom = tag && !tagDrop ? FIGURE.tagBottom : 6
  const live = !agent.leaving
  return (
    <g
      className={`floor-agent floor-${agent.state}${selected ? ' selected' : ''}${live ? '' : ' leaving'}${trim ? ' trim' : ''}`}
      style={trim ? ({ '--trim': `var(${trim})` } as CSSProperties) : undefined}
      data-agent-id={agent.id}
      role={live ? 'button' : undefined}
      tabIndex={live ? 0 : undefined}
      aria-hidden={live ? undefined : true}
      aria-label={live ? `${label} · ${t(`floor.state.${agent.state}`)}` : undefined}
      aria-expanded={live ? selected : undefined}
      aria-controls={live && selected ? AGENT_CARD_ID : undefined}
      onClick={live ? onClick : undefined}
      onKeyDown={live ? onKeyDown : undefined}
      onKeyUp={live ? onKeyUp : undefined}
    >
      <rect className="floor-agent-ring" x={-16} y={-44} width={32} height={44 + bottom} rx={6} />
      <ellipse className="floor-agent-shadow" cx={0} cy={1} rx={10} ry={2.5} />
      <g transform={small ? 'scale(0.85)' : undefined}>
        <g className={agent.state === 'working' && !still ? 'floor-typing' : undefined} style={{ animationDelay: delay }}>
          <rect className="floor-agent-body" x={-6} y={-22} width={12} height={20} rx={3} style={{ fill: tone }} />
          <circle className="floor-agent-head" cx={0} cy={-29} r={6} />
        </g>
      </g>
      {tag && (
        <text className="floor-agent-tag" x={tagX} y={FIGURE.tagBottom - 4 + tagDrop} textAnchor={tagSide > 0 ? 'start' : tagSide < 0 ? 'end' : 'middle'} textLength={tagTextWidth(tag)} lengthAdjust="spacingAndGlyphs">
          {tag}
        </text>
      )}
      {agent.state === 'waiting' && (
        <g className="floor-badge" transform="translate(10 -38)">
          <circle r={6} />
          <text y={3.5} textAnchor="middle">!</text>
        </g>
      )}
      {agent.state === 'resting' && (
        <g className="floor-zz">
          <text x={8} y={-36}>z</text>
          <text x={13} y={-45} style={{ animationDelay: '1s' }}>z</text>
        </g>
      )}
      {bubble.length > 0 && (
        <g className="floor-bubble" transform={`translate(${dx - bw / 2} ${by})`}>
          {bubbleLift > 0 && <line className="floor-bubble-stem" x1={tip} x2={bw / 2 - dx} y1={bh} y2={-by - 40} />}
          <rect width={bw} height={bh} rx={7} />
          <path d={`M${tip - 4} ${bh} L${tip} ${bh + 5} L${tip + 4} ${bh} Z`} />
          {/* Largeur imposée : avec une police de repli (idéogrammes, emojis), le texte reste dans sa bulle. */}
          {bubble.map((line, i) => (
            <text key={i} x={BUBBLE_PAD} y={11.5 + i * FIGURE.bubbleLine} textLength={bubbleTextWidth(line)} lengthAdjust="spacingAndGlyphs">{line}</text>
          ))}
        </g>
      )}
      {/* Zone de clic : toute la silhouette, bulle et étiquette comprises. */}
      <rect className="floor-agent-hit" x={-16} y={top} width={32} height={bottom - top} />
    </g>
  )
}

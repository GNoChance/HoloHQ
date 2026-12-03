import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useT } from '../../i18n/I18n'
import { duration } from '../../lib/time'
import { actionText, type SceneAgent } from '../../lib/floorScene'

interface Props {
  agent: SceneAgent
  /** Nom du projet de l'agent ; null : hors projet. */
  projectName: string | null
  /** Racine de l'étage (position: relative) : la fiche s'y place, sous le personnage marqué `data-agent-id`. */
  root: RefObject<HTMLElement | null>
  /** Change à chaque nouvelle scène : la fiche suit le personnage s'il s'est déplacé. */
  layoutKey: unknown
  /** Ouverte au clavier : le focus entre dans la fiche (son bouton, sinon la fiche elle-même). */
  focusOnOpen: boolean
  onSelect: (projectId: string) => void
  onClose: () => void
}

const CARD_W = 260
/** Une seule fiche à la fois : le personnage sélectionné la désigne par `aria-controls`. */
export const AGENT_CARD_ID = 'floor-agent-card'

/**
 * Le clic qui ferme la fiche ne fait rien d'autre, quel que soit l'élément visé : le `click` qui suit est avalé
 * en phase de capture sur window, avant React et les liens. Sans clic (glissé hors de la cible), la saisie suivante annule.
 */
function swallowNextClick() {
  const stop = (e: Event) => {
    e.stopPropagation()
    e.preventDefault()
    done()
  }
  const done = () => {
    window.removeEventListener('click', stop, true)
    window.removeEventListener('pointerdown', done, true)
    window.removeEventListener('keydown', done, true)
  }
  window.addEventListener('click', stop, true)
  window.addEventListener('pointerdown', done, true)
  window.addEventListener('keydown', done, true)
}

const figureOf = (root: HTMLElement | null, id: string) =>
  root ? Array.from(root.querySelectorAll<SVGGElement>('[data-agent-id]')).find((el) => el.dataset.agentId === id) ?? null : null

/** Fiche d'un agent : popover ancré sous son personnage, fermé par Échap ou un clic en dehors. */
export function AgentCard({ agent, projectName, root, layoutKey, focusOnOpen, onSelect, onClose }: Props) {
  const t = useT()
  const card = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const focused = useRef(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const place = () => {
      const r = root.current
      const fig = figureOf(r, agent.id)
      if (!r || !fig) return setPos(null)
      const box = r.getBoundingClientRect()
      const f = fig.getBoundingClientRect()
      const left = Math.max(0, Math.min(f.left + f.width / 2 - box.left - CARD_W / 2, box.width - CARD_W))
      setPos({ left, top: f.bottom - box.top + 6 })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [agent.id, root, layoutKey])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      onClose()
      figureOf(root.current, agent.id)?.focus()
    }
    // Un clic sur un autre personnage change la fiche (géré par le personnage) ; ailleurs, il la ferme.
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null
      if (!target || card.current?.contains(target) || target.closest('[data-agent-id]')) return
      swallowNextClick()
      onClose()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [agent.id, root, onClose])

  // Une fois placée (visible), la fiche ouverte au clavier reçoit le focus.
  useEffect(() => {
    if (!focusOnOpen || !pos || focused.current) return
    focused.current = true
    ;(button.current ?? card.current)?.focus()
  }, [focusOnOpen, pos])

  const label = agent.label ?? t('floor.untitled')
  const meta = [agent.role, agent.model].filter(Boolean).join(' · ')
  const projectId = agent.projectId
  return (
    <div ref={card} id={AGENT_CARD_ID} tabIndex={-1} className="card popover floor-card" role="dialog" aria-label={label} style={{ width: CARD_W, left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}>
      <div className="floor-card-title">{label}</div>
      <div className={`floor-card-state floor-${agent.state}`}>
        {t(`floor.state.${agent.state}`)} · {t('floor.since', { duration: duration(agent.since, new Date(), t) })}
      </div>
      {meta && <div className="muted mono text-xs">{meta}</div>}
      {agent.action && <div className="mono text-xs">{actionText(agent.action, t)}</div>}
      <div className="muted text-xs">{projectName ?? t('floor.outside')}</div>
      {projectId && (
        <button ref={button} type="button" className="btn mt-2" onClick={() => onSelect(projectId)}>
          {t('floor.openProject')}
        </button>
      )}
    </div>
  )
}

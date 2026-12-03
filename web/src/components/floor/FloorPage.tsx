import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import type { FloorData } from '../../../../shared/types'
import type { FloorView } from '../../../../shared/themes'
import { api } from '../../api'
import { useT } from '../../i18n/I18n'
import { errorText, fail, type Failure } from '../../i18n/errorText'
import { buildScene, updateLeaving, withLeaving, type Leaving, type Scene } from '../../lib/floorScene'
import { useReducedMotion } from '../../lib/useReducedMotion'
import { useEffects } from '../../theme/ThemeProvider'
import { AgentCard } from './AgentCard'
import { OpenspaceView } from './OpenspaceView'
import { PlanetsView } from './PlanetsView'
import { TowerView } from './TowerView'

/** Contrat commun des trois rendus de l'étage. */
export interface FloorViewProps {
  scene: Scene
  /** Poses fixes : ni animation ni déplacement. */
  still: boolean
  /** Agent dont la fiche est ouverte. */
  selected: string | null
  onAgent: (id: string) => void
  /** Clic sur une zone de projet (jamais « hors projet »). */
  onZone: (projectId: string) => void
}

/** Rendu choisi dans les Réglages. */
const VIEWS: Record<FloorView, ComponentType<FloorViewProps>> = {
  planets: PlanetsView,
  tower: TowerView,
  openspace: OpenspaceView,
}

export const POLL_MS = 3000
const NONE: Leaving[] = []

/** L'étage : les agents Claude Code au travail, rafraîchis toutes les 3 s tant que l'onglet est visible. */
export function FloorPage({ view, onSelect }: { view: FloorView; onSelect: (projectId: string) => void }) {
  const t = useT()
  const [data, setData] = useState<FloorData | null>(null)
  const [error, setError] = useState<Failure | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  /** Fiche ouverte au clavier : le focus y entre. */
  const [byKeyboard, setByKeyboard] = useState(false)
  /** Dernière saisie : clavier ou pointeur (lue au moment où un personnage est activé). */
  const keyboard = useRef(false)
  const inFlight = useRef(false)
  const alive = useRef(true)
  const root = useRef<HTMLDivElement>(null)
  const effects = useEffects()
  const reduced = useReducedMotion()
  const still = effects === 'subtle' || reduced

  /** Une seule requête à la fois ; en cas d'échec, la dernière scène reste affichée. */
  const load = useCallback(() => {
    if (inFlight.current) return
    inFlight.current = true
    api
      .get<FloorData>('/api/floor')
      .then((d) => {
        if (!alive.current) return
        setData(d)
        setError(null)
      })
      .catch((e: unknown) => alive.current && setError(fail(e)))
      .finally(() => {
        inFlight.current = false
      })
  }, [])

  useEffect(() => {
    alive.current = true
    load()
    const timer = setInterval(() => {
      if (!document.hidden) load()
    }, POLL_MS)
    const onVisible = () => {
      if (!document.hidden) load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive.current = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  // Agents de la scène précédente : dans une zone trop pleine, ils restent dessinés.
  const kept = useRef<ReadonlySet<string>>(new Set())
  const scene = useMemo(() => {
    if (!data) return null
    const next = buildScene(data, new Date(), kept.current)
    kept.current = new Set(next.zones.flatMap((z) => z.agents.map((a) => a.id)))
    return next
  }, [data])
  // Départs animés : un agent parti des données reste dessiné LEAVE_MS, le temps de s'effacer ; en pose fixe, il part d'un coup.
  // Mis à jour pendant le rendu (et non dans un effet) : l'agent parti n'est jamais retiré puis remis, il ne clignote pas.
  const [track, setTrack] = useState<{ scene: Scene | null; leaving: Leaving[] }>({ scene: null, leaving: [] })
  if (scene && scene !== track.scene) setTrack({ scene, leaving: still ? [] : updateLeaving(track.scene, scene, track.leaving, Date.now()) })
  const leaving = still ? NONE : track.leaving
  useEffect(() => {
    if (leaving.length === 0) return
    const wait = Math.max(0, Math.min(...leaving.map((l) => l.until)) - Date.now())
    const timer = setTimeout(() => setTrack((tr) => ({ ...tr, leaving: tr.leaving.filter((x) => x.until > Date.now()) })), wait + 20)
    return () => clearTimeout(timer)
  }, [leaving])
  const shown = useMemo(() => (scene ? withLeaving(scene, leaving) : null), [scene, leaving])
  const zoneOfAgent = scene ? scene.zones.find((z) => z.agents.some((a) => a.id === selected)) : undefined
  const agent = zoneOfAgent?.agents.find((a) => a.id === selected)
  // Agent parti (ou passé dans le « +N ») : sa fiche se ferme pour de bon.
  useEffect(() => {
    if (scene && selected && !agent) setSelected(null)
  }, [scene, selected, agent])

  useEffect(() => {
    const onKey = () => void (keyboard.current = true)
    const onPointer = () => void (keyboard.current = false)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', onPointer, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onPointer, true)
    }
  }, [])

  const onAgent = useCallback((id: string) => {
    setByKeyboard(keyboard.current)
    setSelected((cur) => (cur === id ? null : id))
  }, [])
  const close = useCallback(() => setSelected(null), [])
  const View = VIEWS[view]

  return (
    <div ref={root} className={`floor${still ? ' floor-still' : ''}`}>
      <header className="floor-head">
        <h1 className="hud-title floor-title">{t('floor.title')}</h1>
        {scene && <div className="floor-counts">{t('floor.counts', { ...scene.counts, count: scene.counts.waiting })}</div>}
        <Legend />
      </header>
      {error && (
        <div className="floor-error err" role="status">
          {errorText(error.error, t)}
        </div>
      )}
      {data && !data.readable && <div className="floor-note err">{t('floor.unreadable')}</div>}
      {data && data.readable && data.agents.length === 0 && <div className="floor-note muted">{t('floor.empty')}</div>}
      {shown ? <View scene={shown} still={still} selected={selected} onAgent={onAgent} onZone={onSelect} /> : !error && <div className="skeleton" style={{ height: 240 }} />}
      {agent && zoneOfAgent && (
        <AgentCard key={agent.id} agent={agent} projectName={zoneOfAgent.name} root={root} layoutKey={scene} focusOnOpen={byKeyboard} onSelect={onSelect} onClose={close} />
      )}
    </div>
  )
}

/**
 * Légende des trois états, avec les mêmes signes que les personnages. En HTML, pas en SVG :
 * `.floor svg` ne désigne que la scène (le script de capture l'attend).
 */
function Legend() {
  const t = useT()
  return (
    <div className="floor-legend">
      <span>
        <i className="floor-legend-bubble" aria-hidden />
        {t('floor.state.working')}
      </span>
      <span>
        <i className="floor-legend-badge" aria-hidden>!</i>
        {t('floor.state.waiting')}
      </span>
      <span>
        <i className="floor-legend-z" aria-hidden>z</i>
        {t('floor.state.resting')}
      </span>
    </div>
  )
}

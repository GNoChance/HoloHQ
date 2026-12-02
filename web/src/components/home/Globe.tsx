import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'
import { Vector3, type Camera, type Group, type Mesh, type MeshBasicMaterial, type Object3D, type PerspectiveCamera } from 'three'
import type { HomeProject, Tier } from '../../../../shared/types'
import { labelRank, maskOverlaps, type LabelBox } from '../../lib/overlap'
import { hottestId, layoutOrbits } from '../../lib/orbits'
import { ago } from '../../lib/time'
import { useT, type T } from '../../i18n/I18n'
import { useEffects, useTheme } from '../../theme/ThemeProvider'
import { globeColors, type GlobeColors } from '../../theme/palette'

const SPHERE = 1.15
/** Vitesse de la rotation auto (rad/s) : 0.4 × 2π/60, l'équivalent d'autoRotateSpeed 0.4. */
const SPIN_SPEED = 0.042
/** Part du cadre occupée par l'orbite lointaine (sa largeur, ou sa hauteur apparente si le cadre est plat). */
const FILL = 0.88
/** Hauteur apparente des orbites inclinées, vues d'en haut, rapportée à leur largeur (au pire de la rotation). */
const ORBIT_HEIGHT_RATIO = 0.92
/** Marges (px) qui gardent les étiquettes dans le cadre : demi-largeur d'une étiquette, hauteur sous le point. */
const LABEL_MARGIN_X = 56
const LABEL_MARGIN_BOTTOM = 34
/** Décalage vertical de l'étiquette sous son point (le translate de .gnode). */
const LABEL_OFFSET_Y = 6
/** Zone réservée au texte central « HOLOHQ / N PROJETS » (.globe-core, 85 × 42 px au plus), en px. */
const CORE_W = 110
const CORE_H = 54

/** Orbite de chaque niveau : rayon, inclinaison, vitesse propre (rad/s) et taille des nœuds. */
const ORBIT: Record<Tier, { radius: number; tilt: [number, number, number]; speed: number; size: number }> = {
  actif: { radius: 1.75, tilt: [0.42, 0, 0.18], speed: 0.12, size: 0.075 },
  recent: { radius: 2.3, tilt: [-0.3, 0, -0.32], speed: 0.07, size: 0.06 },
  veille: { radius: 2.85, tilt: [0.2, 0, 0.5], speed: 0.035, size: 0.04 },
}
const TIERS: Tier[] = ['actif', 'recent', 'veille']

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return reduced
}

function useWindowFocus(): boolean {
  const [focused, setFocused] = useState(() => document.hasFocus())
  useEffect(() => {
    const on = () => setFocused(true)
    const off = () => setFocused(false)
    window.addEventListener('focus', on)
    window.addEventListener('blur', off)
    return () => {
      window.removeEventListener('focus', on)
      window.removeEventListener('blur', off)
    }
  }, [])
  return focused
}

export default function Globe({ projects, onSelect }: { projects: HomeProject[]; onSelect: (id: string) => void }) {
  // Traducteur, thème et effets sont lus ici, hors du Canvas : le contexte React n'y est pas relayé, on les passe en props.
  const t = useT()
  const reduced = useReducedMotion()
  const effects = useEffects()
  const theme = useTheme()
  // Effets discrets (réglage) = mouvement réduit (système) : ni rotation auto, ni orbites qui tournent, ni pulsation.
  const still = reduced || effects === 'subtle'
  // Matériaux aux couleurs du thème, recalculés quand il change (aperçu des Réglages compris).
  const colors = useMemo(() => globeColors(theme), [theme])
  const focused = useWindowFocus()
  // Calque fixe des étiquettes : sans lui, drei les déplace quand le canevas branche ses événements,
  // et la première étiquette ressort vide.
  const labels = useRef<HTMLDivElement>(null)
  // Sans mouvement autonome, on ne rend que sur un changement (glisser, taille, données, thème).
  const frameloop = focused && !still ? 'always' : 'demand'
  // Rotation auto coupée pendant le glisser, reprise 3 s après.
  const [held, setHeld] = useState(false)
  const resume = useRef<number | undefined>(undefined)
  useEffect(() => () => clearTimeout(resume.current), [])
  const onDragStart = useCallback(() => {
    clearTimeout(resume.current)
    setHeld(true)
  }, [])
  const onDragEnd = useCallback(() => {
    clearTimeout(resume.current)
    resume.current = window.setTimeout(() => setHeld(false), 3000)
  }, [])
  return (
    <div className="globe">
      <div className="globe-core" aria-hidden>
        <h4>{t('home.coreTitle')}</h4>
        <span className="mono">{t('home.projectsCount', { count: projects.length })}</span>
      </div>
      <Canvas dpr={[1, 1.5]} frameloop={frameloop} camera={{ position: [0, 3.4, 7.2], fov: 40 }}>
        <SlowTicker active={!focused && !still} />
        <FitCamera />
        <Spin active={!still && !held}>
          <Scene t={t} colors={colors} projects={projects} onSelect={onSelect} still={still} labels={labels as RefObject<HTMLElement>} />
        </Spin>
        <OrbitControls enableZoom={false} enablePan={false} onStart={onDragStart} onEnd={onDragEnd} />
      </Canvas>
      <div className="globe-labels" ref={labels} />
    </div>
  )
}

/** Sans le focus (et quand le globe bouge seul), le rendu passe à la demande : une image toutes les 250 ms. */
function SlowTicker({ active }: { active: boolean }) {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => invalidate(), 250)
    return () => clearInterval(id)
  }, [active, invalidate])
  return null
}

/**
 * Approche la caméra au plus près sans que l'orbite lointaine sorte du cadre : sa largeur occupe FILL
 * de la largeur, ou sa hauteur apparente FILL de la hauteur si le cadre est plus plat que large.
 */
function FitCamera() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const tanV = Math.tan((camera.fov * Math.PI) / 360)
    const tanH = tanV * (size.width / size.height)
    const r = ORBIT.veille.radius
    camera.position.setLength(Math.max(r / (FILL * tanH), (r * ORBIT_HEIGHT_RATIO) / (FILL * tanV)))
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, size, invalidate])
  return null
}

const projected = new Vector3()

/** Position écran d'une étiquette (comme drei), ramenée dans le cadre pour qu'aucune ne soit coupée au bord. */
function labelPosition(el: Object3D, camera: Camera, size: { width: number; height: number }): number[] {
  projected.setFromMatrixPosition(el.matrixWorld).project(camera)
  const x = ((projected.x + 1) * size.width) / 2
  const y = ((1 - projected.y) * size.height) / 2
  const mx = Math.min(LABEL_MARGIN_X, size.width / 2)
  return [Math.min(Math.max(x, mx), size.width - mx), Math.min(y, size.height - LABEL_MARGIN_BOTTOM)]
}

/**
 * Rotation auto du globe entier, à vitesse fixe par seconde (≈ autoRotateSpeed 0.4 d'OrbitControls).
 * Pas d'`autoRotate` d'OrbitControls : il émet `change` à chaque image, donc `invalidate()`, et le rendu
 * à la demande (fenêtre sans focus) ne s'arrêterait jamais ; sa vitesse dépend aussi de la fréquence d'écran.
 */
function Spin({ active, children }: { active: boolean; children: ReactNode }) {
  const group = useRef<Group>(null)
  useFrame((_, delta) => {
    if (active && group.current) group.current.rotation.y += Math.min(delta, 0.5) * SPIN_SPEED
  })
  return <group ref={group}>{children}</group>
}

/** Étiquette inscrite par un ProjectNode ; w et h (px) sont mesurés une fois, 0 = à mesurer. */
interface LabelEntry {
  id: string
  tier: Tier
  hot: boolean
  dot: RefObject<Mesh | null>
  label: RefObject<HTMLButtonElement | null>
  w: number
  h: number
}
type Register = (e: LabelEntry) => () => void

function Scene({ t, colors, projects, onSelect, still, labels }: { t: T; colors: GlobeColors; projects: HomeProject[]; onSelect: (id: string) => void; still: boolean; labels: RefObject<HTMLElement> }) {
  const [hoverTier, setHoverTier] = useState<Tier | null>(null)
  const invalidate = useThree((s) => s.invalidate)
  // En rendu à la demande, une nouvelle réponse de /api/home ou un nouveau thème doivent aussi repeindre le globe.
  useEffect(() => invalidate(), [projects, t, colors, invalidate])

  const entries = useRef(new Map<string, LabelEntry>())
  const register = useCallback<Register>((e) => {
    entries.current.set(e.id, e)
    return () => {
      if (entries.current.get(e.id) === e) entries.current.delete(e.id)
    }
  }, [])
  // Les polices embarquées changent la largeur des étiquettes : on remesure une fois chargées.
  useEffect(() => {
    let alive = true
    void document.fonts?.ready.then(() => {
      if (!alive) return
      for (const e of entries.current.values()) e.w = 0
      invalidate()
    })
    return () => {
      alive = false
    }
  }, [invalidate])
  // Une seule passe par image : derrière le globe (far), puis chevauchements par priorité (masked).
  useFrame(({ camera, size }) => {
    const boxes: LabelBox[] = []
    for (const e of entries.current.values()) {
      const dot = e.dot.current
      const el = e.label.current
      if (!dot || !el) continue
      dot.getWorldPosition(world)
      const far = world.dot(camera.position) < 0
      el.classList.toggle('far', far)
      if (!e.w) {
        e.w = el.offsetWidth
        e.h = el.offsetHeight
      }
      const [x, y] = labelPosition(dot, camera, size)
      boxes.push({ id: e.id, rank: labelRank(e.tier, e.hot, far), pinned: e.hot, box: { x: x - e.w / 2, y: y + LABEL_OFFSET_Y, w: e.w, h: e.h } })
    }
    const core = { x: (size.width - CORE_W) / 2, y: (size.height - CORE_H) / 2, w: CORE_W, h: CORE_H }
    const masked = maskOverlaps(boxes, [core])
    for (const e of entries.current.values()) e.label.current?.classList.toggle('masked', masked.has(e.id))
  })
  const now = new Date()
  const placed = layoutOrbits(projects)
  const hotId = hottestId(projects)
  return (
    <>
      <Sphere colors={colors} />
      {TIERS.map((tier) => (
        <Orbit key={tier} tier={tier} color={colors.line} still={still} lit={hoverTier === tier}>
          {placed
            .filter((pl) => pl.tier === tier)
            .map((pl) => (
              <ProjectNode
                key={pl.id}
                project={projects.find((x) => x.id === pl.id)!}
                angle={pl.angle}
                hot={pl.id === hotId}
                now={now}
                t={t}
                colors={colors}
                still={still}
                labels={labels}
                register={register}
                onSelect={onSelect}
                onHover={(on) => setHoverTier(on ? tier : null)}
              />
            ))}
        </Orbit>
      ))}
    </>
  )
}

/** Cercle de `radius` dans le plan XZ, autour de l'axe Y. */
function circle(radius: number, segments = 96): Float32Array {
  const pts = new Float32Array(segments * 3)
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2
    pts[i * 3] = radius * Math.cos(a)
    pts[i * 3 + 2] = radius * Math.sin(a)
  }
  return pts
}

function Ring({ radius, opacity, color, rotation }: { radius: number; opacity: number; color: string; rotation?: [number, number, number] }) {
  const pts = useMemo(() => circle(radius), [radius])
  return (
    <lineLoop rotation={rotation}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[pts, 3]} />
      </bufferGeometry>
      <lineBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
    </lineLoop>
  )
}

/** Sphère en fil de fer, avec quelques méridiens et parallèles plus lumineux et un halo. */
function Sphere({ colors }: { colors: GlobeColors }) {
  return (
    <group>
      <mesh>
        <sphereGeometry args={[SPHERE, 24, 16]} />
        <meshBasicMaterial color={colors.line} wireframe transparent opacity={0.1} depthWrite={false} />
      </mesh>
      <mesh>
        <sphereGeometry args={[SPHERE * 0.98, 32, 16]} />
        <meshBasicMaterial color={colors.core} transparent opacity={0.35} depthWrite={false} />
      </mesh>
      <mesh>
        <sphereGeometry args={[SPHERE * 1.18, 32, 16]} />
        <meshBasicMaterial color={colors.line} transparent opacity={0.05} depthWrite={false} />
      </mesh>
      {[0, Math.PI / 3, (2 * Math.PI) / 3].map((a) => (
        <Ring key={`m${a}`} radius={SPHERE} opacity={0.4} color={colors.line} rotation={[Math.PI / 2, a, 0]} />
      ))}
      <Ring radius={SPHERE} opacity={0.5} color={colors.line} />
      {[-0.5, 0.5].map((y) => (
        <group key={`p${y}`} position={[0, y * SPHERE, 0]}>
          <Ring radius={SPHERE * Math.sqrt(1 - y * y)} opacity={0.3} color={colors.line} />
        </group>
      ))}
    </group>
  )
}

/** Orbite inclinée de son niveau ; les nœuds tournent avec elle à sa vitesse propre. */
function Orbit({ tier, color, still, lit, children }: { tier: Tier; color: string; still: boolean; lit: boolean; children: ReactNode }) {
  const { radius, tilt, speed } = ORBIT[tier]
  const spin = useRef<Group>(null)
  useFrame((_, delta) => {
    if (!still && spin.current) spin.current.rotation.y += Math.min(delta, 0.5) * speed
  })
  const base = tier === 'veille' ? 0.18 : tier === 'recent' ? 0.3 : 0.45
  return (
    <group rotation={tilt}>
      <Ring radius={radius} opacity={lit ? 0.9 : base} color={color} />
      <group ref={spin}>{children}</group>
    </group>
  )
}

const world = new Vector3()

function ProjectNode({ project: p, angle, hot, now, t, colors, still, labels, register, onSelect, onHover }: {
  project: HomeProject
  angle: number
  hot: boolean
  now: Date
  t: T
  colors: GlobeColors
  still: boolean
  labels: RefObject<HTMLElement>
  register: Register
  onSelect: (id: string) => void
  onHover: (on: boolean) => void
}) {
  const { radius, size: baseSize } = ORBIT[p.tier]
  const cold = p.tier === 'veille' && !hot
  const size = hot ? 0.095 : baseSize
  const dot = useRef<Mesh>(null)
  const halo = useRef<Mesh>(null)
  const label = useRef<HTMLButtonElement>(null)

  // Inscrit l'étiquette auprès de Scene, qui gère « derrière le globe » et les chevauchements.
  useEffect(() => register({ id: p.id, tier: p.tier, hot, dot, label, w: 0, h: 0 }), [register, p, hot, t])

  useFrame(({ clock }) => {
    if (hot && halo.current) {
      const k = still ? 0.5 : (Math.sin(clock.elapsedTime * 3) + 1) / 2
      halo.current.scale.setScalar(1 + k * 0.6)
      ;(halo.current.material as MeshBasicMaterial).opacity = 0.35 - k * 0.2
    }
  })

  return (
    <group position={[radius * Math.cos(angle), 0, radius * Math.sin(angle)]}>
      <mesh ref={dot}>
        <sphereGeometry args={[size, 12, 8]} />
        <meshBasicMaterial color={hot ? colors.hot : cold ? colors.cold : colors.line} />
      </mesh>
      {hot && (
        <mesh ref={halo}>
          <sphereGeometry args={[size * 2, 16, 12]} />
          <meshBasicMaterial color={colors.hot} transparent opacity={0.25} depthWrite={false} />
        </mesh>
      )}
      <Html portal={labels} zIndexRange={[30, 10]} calculatePosition={labelPosition}>
        <button
          ref={label}
          className={`gnode${hot ? ' hot' : ''}${cold ? ' cold' : ''}`}
          onClick={() => onSelect(p.id)}
          onPointerEnter={() => onHover(true)}
          onPointerLeave={() => onHover(false)}
          onFocus={() => onHover(true)}
          onBlur={() => onHover(false)}
        >
          {p.name}
          {p.tier !== 'veille' && p.lastActivity && <small>{ago(p.lastActivity, now, t)}</small>}
          <span className="gtip">
            <span>⎇ {p.branch ?? '—'}</span>
            <span>{t('todo.dirty', { count: p.dirty })}</span>
            <span>{p.lastSubject ?? t('home.noCommit')}</span>
          </span>
        </button>
      </Html>
    </group>
  )
}

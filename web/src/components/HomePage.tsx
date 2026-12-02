import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { HomeData } from '../../../shared/types'
import { api } from '../api'
import { hasWebGL } from '../lib/webgl'
import { DeadlinesPanel } from './home/DeadlinesPanel'
import { OrbitsFallback } from './home/OrbitsFallback'
import { Readout } from './home/Readout'
import { ResumePanel } from './home/ResumePanel'
import { TodoPanel } from './home/TodoPanel'
import { useT } from '../i18n/I18n'
import { errorText, fail, type Failure } from '../i18n/errorText'

/** three.js n'arrive qu'avec ce morceau, téléchargé au premier affichage de l'accueil. */
const Globe = lazy(() => import('./home/Globe'))

interface Props {
  onSelect: (id: string) => void
  /** Skill lancée par le panneau Reprendre (config.skills.resume). */
  resumeSkill: string
  /** Claude Code absent : le panneau Reprendre désactive son bouton. */
  claudeMissing: boolean
  onRecheck: () => Promise<void>
  /** ↻ ACTUALISER de l'app : vide les caches serveur, recharge la liste des projets et les badges. */
  onRefresh: () => Promise<void>
  /** Appelé après chaque chargement réussi, pour que la barre latérale suive l'accueil. */
  onRefreshed: () => void
}

export function HomePage({ onSelect, resumeSkill, claudeMissing, onRecheck, onRefresh, onRefreshed }: Props) {
  const t = useT()
  const [data, setData] = useState<HomeData | null>(null)
  const [error, setError] = useState<Failure | null>(null)
  const dataRef = useRef<HomeData | null>(null)
  const seq = useRef(0)
  const notify = useRef(onRefreshed)
  notify.current = onRefreshed
  const webgl = hasWebGL()

  /** Charge /api/home ; seule la dernière requête lancée a le droit d'écrire. */
  const load = useCallback((refreshed = true) => {
    const id = ++seq.current
    return api
      .get<HomeData>('/api/home')
      .then((d) => {
        if (id !== seq.current) return
        dataRef.current = d
        setData(d)
        setError(null)
        if (refreshed) notify.current()
      })
      .catch((e: unknown) => {
        if (id !== seq.current) return
        setError(fail(e))
      })
  }, [])

  useEffect(() => {
    load()
    const timer = setInterval(() => {
      if (!document.hidden) load()
    }, 5 * 60_000)
    const onFocus = () => {
      const d = dataRef.current
      if (!d || Date.now() - new Date(d.generatedAt).getTime() > 60_000) load()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [load])

  const refresh = async () => {
    await onRefresh()
    // La liste des projets vient d'être rechargée par onRefresh : inutile de la redemander.
    void load(false)
  }
  const retry = () => void load()

  return (
    <div className="home-grid">
      <div className="home-readout"><Readout data={data} error={error} onRefresh={refresh} /></div>
      <div className="home-globe">
        {!data && error ? (
          <Failed label={t('home.projects')} error={error} onRetry={retry} />
        ) : !data ? (
          <div className="skeleton" style={{ height: 320, width: '100%' }} />
        ) : webgl ? (
          <GlobeBoundary fallback={<OrbitsFallback projects={data.projects} onSelect={onSelect} />}>
            <Suspense fallback={<OrbitsFallback projects={data.projects} onSelect={onSelect} />}>
              <Globe projects={data.projects} onSelect={onSelect} />
            </Suspense>
          </GlobeBoundary>
        ) : (
          <OrbitsFallback projects={data.projects} onSelect={onSelect} />
        )}
      </div>
      <div className="home-resume">{data ? <ResumePanel resume={data.resume} resumeSkill={resumeSkill} claudeMissing={claudeMissing} onRecheck={onRecheck} /> : error ? <Failed label={t('home.resume')} error={error} onRetry={retry} /> : <Skeleton />}</div>
      <div className="home-deadlines">{data ? <DeadlinesPanel deadlines={data.deadlines} onSelect={onSelect} /> : error ? <Failed label={t('home.deadlines')} error={error} onRetry={retry} /> : <Skeleton />}</div>
      <div className="home-todo">{data ? <TodoPanel todo={data.todo} onSelect={onSelect} /> : error ? <Failed label={t('home.todo')} error={error} onRetry={retry} /> : <Skeleton />}</div>
    </div>
  )
}

/** Si le globe échoue (morceau introuvable, contexte WebGL refusé…), l'accueil garde les orbites SVG. */
class GlobeBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/** Premier chargement en échec : le panneau le dit et propose de réessayer, au lieu d'un squelette sans fin. */
function Failed({ label, error, onRetry }: { label: string; error: Failure; onRetry: () => void }) {
  const t = useT()
  return (
    <div className="card home-panel w-full">
      <div className="label">{label}</div>
      <div className="err">{t('home.unavailable', { detail: errorText(error.error, t) })}</div>
      <button className="btn mt-3" onClick={onRetry}>{t('home.retry')}</button>
    </div>
  )
}

function Skeleton() {
  return (
    <div className="card home-panel">
      <div className="skeleton" style={{ width: '40%' }} />
      <div className="skeleton" />
      <div className="skeleton" style={{ width: '70%' }} />
    </div>
  )
}

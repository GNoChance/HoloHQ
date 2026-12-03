import { useCallback, useEffect, useState } from 'react'
import type { ConfigInfo, LocalProject, ProjectDetail, RemoteRepo } from '../../shared/types'
import { api } from './api'
import { I18nProvider } from './i18n/I18n'
import { DEFAULT_APPEARANCE, floorViewOf } from '../../shared/themes'
import { ThemeProvider } from './theme/ThemeProvider'
import { Welcome } from './components/Welcome'
import { DemoBanner } from './components/DemoBanner'
import { FloorPage } from './components/floor/FloorPage'
import { HomePage } from './components/HomePage'
import { IdeasTabs } from './components/IdeasTabs'
import { ActionsCard } from './components/ActionsCard'
import { ProjectHeader } from './components/ProjectHeader'
import { ProjectThread } from './components/ProjectThread'
import { SkillsBar } from './components/SkillsBar'
import { Sidebar } from './components/Sidebar'
import type { ProjectWithGit } from './components/Sidebar'
import { SprintCard } from './components/SprintCard'
import { useT } from './i18n/I18n'
import { errorText, fail, type Failure } from './i18n/errorText'
import { readUiPrefs, saveUiPrefs } from './lib/uiPrefs'

type DetailResp = ProjectDetail | { detail: null; reason: string }

function readSelected(): string | null {
  return new URLSearchParams(location.search).get('p')
}

/** `?view=floor` : l'étage à la place de l'accueil (un projet choisi passe devant). */
function readFloor(): boolean {
  return new URLSearchParams(location.search).get('view') === 'floor'
}

/** Écran d'attente (ou d'échec) de la config, déjà dans la langue et le thème gardés en cache. */
function Splash({ failure }: { failure: Failure | null }) {
  const t = useT()
  return failure ? <div className="err p-6">{errorText(failure.error, t)}</div> : <div className="muted p-6">{t('app.loading')}</div>
}

/** Charge la config ; premier lancement = écran Bienvenue, sinon le cockpit. */
export function App() {
  const [cached] = useState(readUiPrefs)
  const [config, setConfig] = useState<ConfigInfo | null>(null)
  const [configErr, setConfigErr] = useState<Failure | null>(null)
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    let alive = true
    api
      .get<ConfigInfo>('/api/config')
      .then((c) => {
        if (!alive) return
        setConfig(c)
        setConfigErr(null)
      })
      .catch((e: unknown) => alive && setConfigErr(fail(e)))
    return () => {
      alive = false
    }
  }, [reloads])
  const reload = useCallback(() => setReloads((n) => n + 1), [])
  // Chaque config reçue (chargement, enregistrement, revérification) met à jour le cache du premier écran.
  useEffect(() => {
    if (config) saveUiPrefs({ language: config.language ?? 'en', appearance: config.appearance ?? DEFAULT_APPEARANCE })
  }, [config])
  // Échec du démarrage auto demandé à l'écran Bienvenue : affiché un instant sur l'accueil.
  const [autostartErr, setAutostartErr] = useState<Failure | null>(null)
  const closeBanner = useCallback(() => setAutostartErr(null), [])
  const welcomeDone = (f?: Failure) => {
    if (f) setAutostartErr(f)
    reload()
  }

  // Tant que la config n'est pas chargée : langue et apparence du dernier chargement (anglais et Holo la première fois).
  const appearance = config ? (config.appearance ?? DEFAULT_APPEARANCE) : cached.appearance
  const lang = config ? (config.language ?? 'en') : cached.language
  const recheck = async () => {
    try {
      setConfig(await api.get<ConfigInfo>('/api/config?refresh=1'))
    } catch {
      /* on garde l'état affiché */
    }
  }
  return (
    <ThemeProvider appearance={appearance}>
      <I18nProvider lang={lang}>
        {!config ? <Splash failure={configErr} /> : config.firstRun ? <Welcome info={config} onDone={welcomeDone} onRecheck={recheck} /> : <Cockpit config={config} onConfigSaved={reload} onRecheck={recheck} banner={autostartErr} onBannerClose={closeBanner} />}
        {config?.demo && <DemoBanner />}
      </I18nProvider>
    </ThemeProvider>
  )
}

function Cockpit({ config, onConfigSaved, onRecheck, banner, onBannerClose }: { config: ConfigInfo; onConfigSaved: () => void; onRecheck: () => Promise<void>; banner: Failure | null; onBannerClose: () => void }) {
  const t = useT()
  useEffect(() => {
    if (!banner) return
    const id = setTimeout(onBannerClose, 15000)
    return () => clearTimeout(id)
  }, [banner, onBannerClose])
  // Outils pas encore détectés (null) : on ne désactive rien.
  const claudeMissing = config.tools?.claude === false
  const [projects, setProjects] = useState<ProjectWithGit[] | null>(null)
  const [projErr, setProjErr] = useState<Failure | null>(null)
  const [rawSelected, setSelected] = useState<string | null>(readSelected)
  const [floor, setFloor] = useState(readFloor)
  const [detail, setDetail] = useState<ProjectDetail | null | undefined>(undefined)
  const [noRepo, setNoRepo] = useState(false)
  const [detailErr, setDetailErr] = useState<Failure | null>(null)
  const [tick, setTick] = useState(0)
  // Un id sans projet correspondant (URL périmée, projet supprimé) équivaut à l'accueil.
  const selected = projects && rawSelected && !projects.some((p) => p.id === rawSelected) ? null : rawSelected

  /** Recharge la liste ; résout avec elle, ou null en cas d'échec. */
  const loadProjects = useCallback(
    () =>
      api
        .get<ProjectWithGit[]>('/api/projects')
        .then((p) => {
          setProjects(p)
          setProjErr(null)
          setSelected((cur) => (cur && p.some((x) => x.id === cur) ? cur : null))
          return p
        })
        .catch((e: unknown) => {
          setProjErr(fail(e))
          return null
        }),
    [],
  )

  useEffect(() => {
    void loadProjects()
  }, [loadProjects])

  useEffect(() => {
    const onPop = () => {
      setSelected(readSelected())
      setFloor(readFloor())
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const select = (id: string) => {
    const go = () => {
      history.pushState(null, '', `?p=${encodeURIComponent(id)}`)
      setSelected(id)
      setFloor(false)
    }
    // Projet apparu hors de HoloHQ (vu par l'accueil, pas encore par la liste) : on recharge la liste d'abord.
    if (projects && !projects.some((p) => p.id === id)) {
      void loadProjects().then((p) => {
        if (p?.some((x) => x.id === id)) go()
      })
    } else go()
  }

  const goHome = () => {
    if (selected === null && !floor) return
    history.pushState(null, '', location.pathname)
    setSelected(null)
    setFloor(false)
  }

  const goFloor = () => {
    if (selected === null && floor) return
    history.pushState(null, '', '?view=floor')
    setSelected(null)
    setFloor(true)
  }

  useEffect(() => {
    if (selected && readSelected() !== selected) history.replaceState(null, '', `?p=${encodeURIComponent(selected)}`)
  }, [selected])

  useEffect(() => {
    if (projects && selected === null && readSelected() !== null) history.replaceState(null, '', location.pathname)
  }, [projects, selected, rawSelected])

  useEffect(() => {
    if (!selected) return
    let alive = true
    setDetail(undefined)
    setNoRepo(false)
    setDetailErr(null)
    api
      .get<DetailResp>(`/api/projects/${selected}/detail`)
      .then((d) => {
        if (!alive) return
        if ('reason' in d) {
          setNoRepo(true)
          setDetail(null)
        } else setDetail(d)
      })
      .catch((e: unknown) => {
        if (!alive) return
        setDetailErr(fail(e))
      })
    return () => {
      alive = false
    }
  }, [selected, tick])

  const refresh = async () => {
    try {
      await api.post('/api/refresh')
    } catch {
      /* le rechargement réessaiera */
    }
    void loadProjects()
    setTick((n) => n + 1)
  }
  const changed = () => setTick((n) => n + 1)
  const created = (p: LocalProject) => {
    select(p.id)
    void loadProjects()
    changed()
  }

  const [remotes, setRemotes] = useState<RemoteRepo[]>([])
  useEffect(() => {
    let alive = true
    api
      .get<RemoteRepo[]>('/api/remotes?all=1')
      .then((r) => alive && setRemotes(r))
      .catch(() => alive && setRemotes([]))
    return () => {
      alive = false
    }
  }, [tick])

  const project = projects?.find((p) => p.id === selected)
  const remote = project?.repo ? remotes.find((r) => r.owner.toLowerCase() === project.repo!.owner.toLowerCase() && r.name.toLowerCase() === project.repo!.name.toLowerCase()) : undefined
  const githubUrl = project?.repo ? `https://github.com/${project.repo.owner}/${project.repo.name}` : null

  return (
    <div className="flex h-full">
      <Sidebar config={config} onConfigSaved={() => { onConfigSaved(); void refresh() }} projects={projects} error={projErr} selected={selected} floor={floor} onSelect={select} onHome={goHome} onFloor={goFloor} refreshKey={tick} onProjectCreated={created} />
      <div className="relative min-w-0 flex-1 overflow-hidden">
      <div className="hud-scan" aria-hidden />
      <main className="h-full overflow-y-auto p-6">
        {banner && (
          <div className="card err mx-auto mb-4 flex max-w-5xl items-center justify-between gap-2 text-xs" role="alert">
            <span>{errorText(banner.error, t)}</span>
            <button type="button" className="btn" onClick={onBannerClose}>{t('banner.dismiss')}</button>
          </div>
        )}
        {project ? (
          <div className="mx-auto flex max-w-5xl flex-col gap-4">
            <ProjectHeader key={project.id} owner={config.owner} claudeMissing={claudeMissing} onRecheck={onRecheck} project={project} githubUrl={githubUrl} pushedAt={remote?.pushedAt ?? null} openPrs={detail?.openPrs ?? 0} onRefresh={refresh} onPublished={refresh} />
            <div className="project-split">
              <ProjectThread key={`th-${project.id}`} project={project} detail={detail} noRepo={noRepo} resumeSkill={config.skills.resume} claudeMissing={claudeMissing} detailErr={detailErr} onChanged={changed} />
              <div className="flex min-w-0 flex-col gap-4">
                <ActionsCard key={`act-${project.id}`} project={project} detail={detail} githubUrl={githubUrl} error={detailErr} />
                <SprintCard key={`spr-${project.id}`} project={project} detail={detail} noRepo={noRepo} error={detailErr} onChanged={changed} />
              </div>
            </div>
            <SkillsBar key={`s${project.id}`} projectId={project.id} claudeMissing={claudeMissing} />
            <IdeasTabs key={`i${project.id}`} project={project} detail={detail} noRepo={noRepo} error={detailErr} onChanged={changed} />
          </div>
        ) : selected === null && floor ? (
          <FloorPage view={floorViewOf(config.appearance ?? DEFAULT_APPEARANCE)} onSelect={select} />
        ) : selected === null ? (
          <HomePage onSelect={select} resumeSkill={config.skills.resume} claudeMissing={claudeMissing} onRecheck={onRecheck} onRefresh={refresh} onRefreshed={loadProjects} />
        ) : (
          <div className="muted">{t('app.loading')}</div>
        )}
      </main>
      </div>
    </div>
  )
}

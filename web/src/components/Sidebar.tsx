import { useEffect, useState } from 'react'
import type { ConfigInfo, GitStatus, LocalProject, RemoteRepo } from '../../../shared/types'
import { api } from '../api'
import { ConfirmDialog } from './ConfirmDialog'
import { groupProjects, isVeilleOpen } from '../lib/groups'
import { NewProjectDialog } from './NewProjectDialog'
import { draftFrom, draftToBody, draftValid, SettingsForm, type ConfigDraft } from './SettingsForm'
import { useT } from '../i18n/I18n'
import { errorText, fail, type Failure } from '../i18n/errorText'
import { useAppearancePreview } from '../theme/ThemeProvider'

export type ProjectWithGit = LocalProject & { git: GitStatus | { error: string } }

interface Props {
  config: ConfigInfo
  onConfigSaved: () => void
  projects: ProjectWithGit[] | null
  error: Failure | null
  selected: string | null
  /** L'étage est affiché (aucun projet choisi). */
  floor: boolean
  onSelect: (id: string) => void
  onHome: () => void
  onFloor: () => void
  refreshKey: number
  onProjectCreated: (p: LocalProject) => void
}

/** Réglages dans une boîte modale ; le brouillon est local jusqu'à « Enregistrer », sauf le thème, montré tout de suite en aperçu (Annuler le retire). */
function SettingsDialog({ config, onClose, onSaved }: { config: ConfigInfo; onClose: () => void; onSaved: () => void }) {
  const t = useT()
  const [draft, setDraft] = useState<ConfigDraft>(() => draftFrom(config, false))
  const preview = useAppearancePreview(draft.appearance)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<Failure | null>(null)
  async function save() {
    setBusy(true)
    setErr(null)
    try {
      await api.post('/api/config', draftToBody(draft))
      // Enregistré : l'aperçu reste affiché jusqu'au rechargement de la config, sans revenir un instant à l'ancien thème.
      preview.keep()
      onSaved()
      onClose()
    } catch (e) {
      setErr(fail(e))
      setBusy(false)
    }
  }
  return (
    <ConfirmDialog title={t('sidebar.settingsTitle')} wide confirmLabel={t('sidebar.save')} busy={busy} error={err ? errorText(err.error, t) : null} disabled={!draftValid(draft)} onConfirm={() => void save()} onCancel={onClose}>
      <SettingsForm info={config} draft={draft} onChange={setDraft} advanced />
    </ConfirmDialog>
  )
}

export function Sidebar({ config, onConfigSaved, projects, error, selected, floor, onSelect, onHome, onFloor, refreshKey, onProjectCreated }: Props) {
  const t = useT()
  const [creating, setCreating] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const projectsRoot = config.projectsRoot
  const sep = config.platform === 'win32' ? '\\' : '/'
  const [cloning, setCloning] = useState<RemoteRepo | null>(null)
  const [cloneBusy, setCloneBusy] = useState(false)
  const [cloneErr, setCloneErr] = useState<Failure | null>(null)

  async function doClone(r: RemoteRepo) {
    setCloneBusy(true)
    setCloneErr(null)
    try {
      const p = await api.post<LocalProject>(`/api/remotes/${encodeURIComponent(r.name)}/clone`)
      setCloning(null)
      onProjectCreated(p)
    } catch (e) {
      setCloneErr(fail(e))
    } finally {
      setCloneBusy(false)
    }
  }

  const [veilleOpen, setVeilleOpen] = useState(false)
  const [all, setAll] = useState(false)
  const [remotes, setRemotes] = useState<RemoteRepo[] | null>(null)
  const [remoteErr, setRemoteErr] = useState<Failure | null>(null)

  useEffect(() => {
    let alive = true
    setRemotes(null)
    setRemoteErr(null)
    api
      .get<RemoteRepo[]>(`/api/remotes${all ? '?all=1' : ''}`)
      .then((r) => alive && setRemotes(r))
      .catch((e: unknown) => alive && setRemoteErr(fail(e)))
    return () => {
      alive = false
    }
  }, [all, refreshKey])

  const prs: Record<string, number> = {}
  for (const r of remotes ?? []) if (r.localPath && r.openPrs > 0) prs[r.localPath.toLowerCase()] = r.openPrs
  // Dépôts sans copie locale : section « Sur GitHub ».
  const remoteOnly = (remotes ?? []).filter((r) => !r.localPath)

  const renderItem = (p: ProjectWithGit) => {
    const n = prs[p.path.toLowerCase()]
    return (
      <button key={p.id} className={`side-item ${selected === p.id ? 'active' : ''}`} aria-current={selected === p.id ? 'page' : undefined} onClick={() => onSelect(p.id)} title={p.duplicates.length ? t('sidebar.alsoCloned', { list: p.duplicates.join(', ') }) : p.path}>
        <span className="truncate">{p.name}</span>
        {n ? <span className="badge">{t('sidebar.prBadge', { count: n })}</span> : null}
      </button>
    )
  }
  const renderGroup = (title: string, list: ProjectWithGit[]) =>
    list.length > 0 && (
      <>
        <div className="label mt-2">{title}</div>
        {list.map(renderItem)}
      </>
    )
  const groups = projects ? groupProjects(projects, new Date()) : null

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col gap-2 overflow-y-auto border-r p-3" style={{ borderColor: 'var(--line)' }}>
      <button className={`side-item ${selected === null && !floor ? 'active' : ''}`} aria-current={selected === null && !floor ? 'page' : undefined} onClick={onHome}>
        {t('sidebar.home')}
      </button>
      <button className={`side-item ${selected === null && floor ? 'active' : ''}`} aria-current={selected === null && floor ? 'page' : undefined} onClick={onFloor}>
        {t('sidebar.floor')}
      </button>
      <button className="btn btn-primary w-full justify-center" onClick={() => setCreating(true)}>
        {t('sidebar.new')}
      </button>

      <div className="label mt-2">{t('sidebar.onThisPc')}</div>
      {error && <div className="err text-xs">{errorText(error.error, t)}</div>}
      {!projects && !error && [0, 1, 2, 3].map((i) => <div key={i} className="skeleton" />)}
      {groups && (
        <>
          {renderGroup(t('sidebar.active'), groups.actif)}
          {renderGroup(t('sidebar.recent'), groups.recent)}
          {groups.veille.length > 0 && (
            <>
              <div className="label mt-2">{t('sidebar.dormant')}</div>
              {isVeilleOpen(veilleOpen, selected, groups.veille) ? (
                <>
                  {groups.veille.map(renderItem)}
                  {!groups.veille.some((p) => p.id === selected) && <button className="btn" onClick={() => setVeilleOpen(false)}>{t('sidebar.collapse')}</button>}
                </>
              ) : (
                <button className="btn" onClick={() => setVeilleOpen(true)}>{t('sidebar.others', { count: groups.veille.length })}</button>
              )}
            </>
          )}
        </>
      )}

      <div className="label mt-3">{t('sidebar.onGithub')}</div>
      {remoteErr && <div className="err text-xs">{errorText(remoteErr.error, t)}</div>}
      {!remotes && !remoteErr && [0, 1, 2].map((i) => <div key={i} className="skeleton" />)}
      {remoteOnly.map((r) => (
        <div key={`${r.owner}/${r.name}`} className="side-item muted" title={r.url} style={{ cursor: 'default' }}>
          <span className="truncate">{r.name}</span>
          <button className="btn" style={{ padding: '1px 8px', fontSize: 12 }} onClick={() => { setCloneErr(null); setCloning(r) }}>{t('sidebar.clone')}</button>
        </div>
      ))}
      {remotes && remoteOnly.length === 0 && <div className="muted text-xs">{t('sidebar.nothingToClone')}</div>}

      <label className="muted mt-auto flex cursor-pointer items-center gap-2 pt-3 text-xs">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
        {t('sidebar.forksArchived')}
      </label>
      <button className="btn w-full justify-center" onClick={() => setSettingsOpen(true)}>{t('sidebar.settings')}</button>
      {settingsOpen && <SettingsDialog config={config} onClose={() => setSettingsOpen(false)} onSaved={onConfigSaved} />}
      {creating && <NewProjectDialog root={projectsRoot} sep={sep} kickoffSkill={config.skills.kickoff} onClose={() => setCreating(false)} onCreated={onProjectCreated} />}
      {cloning && (
        <ConfirmDialog title={t('sidebar.cloneTitle')} confirmLabel={t('sidebar.clone')} busy={cloneBusy} error={cloneErr ? errorText(cloneErr.error, t) : null} onConfirm={() => void doClone(cloning)} onCancel={() => setCloning(null)}>
          <div className="text-xs">
            {t('sidebar.cloneCopy')} <b>{cloning.owner}/{cloning.name}</b> ({cloning.isPrivate ? t('dialog.private') : t('dialog.public')}) {t('sidebar.cloneInto')} <b>{projectsRoot}{sep}{cloning.name}</b>.
          </div>
        </ConfirmDialog>
      )}
    </aside>
  )
}

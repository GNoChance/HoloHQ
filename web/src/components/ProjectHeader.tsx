import { useState } from 'react'
import { REPO_NAME, suggestRepoName } from '../../../shared/repoName'
import type { LocalProject } from '../../../shared/types'
import { api } from '../api'
import { ClaudeMissingNote } from './ClaudeMissing'
import { ConfirmDialog } from './ConfirmDialog'
import type { ProjectWithGit } from './Sidebar'
import { useT } from '../i18n/I18n'
import { ago } from '../lib/time'
import { errorText, fail, notice, noticeText, type Failure, type Notice } from '../i18n/errorText'

interface Props {
  owner: string | null
  /** Claude Code absent de la machine : la note explicative s'affiche sous l'en-tête. */
  claudeMissing: boolean
  onRecheck: () => Promise<void>
  project: ProjectWithGit
  githubUrl: string | null
  pushedAt: string | null
  openPrs: number
  onRefresh: () => void
  onPublished: () => void
}

export function ProjectHeader({ owner, claudeMissing, onRecheck, project, githubUrl, pushedAt, openPrs, onRefresh, onPublished }: Props) {
  const t = useT()
  const [publishing, setPublishing] = useState(false)
  const [pubPublic, setPubPublic] = useState(false)
  const [pubBusy, setPubBusy] = useState(false)
  const [pubErr, setPubErr] = useState<Failure | null>(null)
  const [repoName, setRepoName] = useState(() => suggestRepoName(project.name))
  const nameOk = REPO_NAME.test(repoName)

  async function publish() {
    setPubBusy(true)
    setPubErr(null)
    try {
      await api.post<LocalProject>(`/api/projects/${project.id}/publish`, { repoName, isPublic: pubPublic })
      setPublishing(false)
      onPublished()
    } catch (e) {
      setPubErr(fail(e))
    } finally {
      setPubBusy(false)
    }
  }
  const [msg, setMsg] = useState<Notice | Failure | null>(null)
  const g = project.git
  const now = new Date()

  async function vscode() {
    try {
      await api.post(`/api/projects/${project.id}/open-vscode`)
      setMsg(notice('project.vscodeLaunched'))
    } catch (e) {
      setMsg(fail(e))
    }
  }

  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <span className="hud-title text-2xl font-bold">{project.name}</span>
        <div className="muted mt-1 text-xs">
          {'error' in g ? (
            <span className="err">{t('project.gitUnavailable')}</span>
          ) : (
            <>
              ⎇ {g.branch} · {g.modified + g.untracked === 0 ? <span style={{ color: 'var(--ok)' }}>{t('project.clean')}</span> : <span style={{ color: 'var(--warn)' }}>{t('project.modified', { count: g.modified + g.untracked })}</span>}
              {g.ahead ? ` · ${t('project.unpushed', { count: g.ahead })}` : ''}
              {g.lastCommit ? ` · ${t('project.lastCommit', { when: ago(g.lastCommit.date, now, t) })}` : ''}
              {pushedAt ? ` · ${t('project.lastPush', { when: ago(pushedAt, now, t) })}` : ''}
              {openPrs > 0 ? <span className="badge ml-2">{t('project.openPrs', { count: openPrs })}</span> : null}
            </>
          )}
          {msg && <span className="ml-3" style={{ color: 'var(--cyan)' }}>{noticeText(msg, t)}</span>}
        </div>
      </div>
      <div className="relative flex gap-2">
        <button className="btn" onClick={vscode}>VS Code</button>
        {githubUrl && (
          <a className="btn" href={githubUrl} target="_blank" rel="noreferrer">GitHub ↗</a>
        )}
        {!project.repo && <button className="btn" onClick={() => { setPubErr(null); setRepoName(suggestRepoName(project.name)); setPublishing(true) }}>{t('project.publish')}</button>}
        <button className="btn" onClick={onRefresh}>{t('project.refresh')}</button>
        {publishing && (
          <ConfirmDialog title={t('project.publish')} confirmLabel={t('project.publishConfirm')} busy={pubBusy} error={pubErr ? errorText(pubErr.error, t) : null} disabled={!nameOk} onConfirm={() => void publish()} onCancel={() => setPublishing(false)}>
            <div className="text-xs">
              {t('project.publishCreates')} <b>{owner ?? t('project.yourAccount')}/{repoName}</b> {t('project.publishFrom')} <b>{project.path}</b> {t('project.publishPushes')}
            </div>
            <label className="flex flex-col gap-1 text-xs">
              {t('project.repoName')}
              <input type="text" value={repoName} onChange={(e) => setRepoName(e.target.value)} aria-invalid={!nameOk} />
              {!nameOk && <span className="err">{t('project.repoNameInvalid')}</span>}
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={pubPublic} onChange={(e) => setPubPublic(e.target.checked)} /> {t('project.publicRepo')}
            </label>
          </ConfirmDialog>
        )}
      </div>
      {claudeMissing && (
        <div className="w-full">
          <ClaudeMissingNote onRecheck={onRecheck} />
        </div>
      )}
    </header>
  )
}

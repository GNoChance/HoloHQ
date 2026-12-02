import { useState } from 'react'
import { REPO_NAME, suggestRepoName } from '../../../shared/repoName'
import type { LocalProject, SkillInfo } from '../../../shared/types'
import { api } from '../api'
import { ClaudeMissingNote } from './ClaudeMissing'
import { ConfirmDialog } from './ConfirmDialog'
import type { ProjectWithGit } from './Sidebar'
import { useT } from '../i18n/I18n'
import type { Key } from '../i18n/en'
import { ago } from '../lib/time'
import { errorText, fail, notice, noticeText, type Failure, type Notice } from '../i18n/errorText'

const SCOPE_LABEL: Record<SkillInfo['scope'], Key> = { projet: 'project.scopeProject', global: 'project.scopeGlobal', plugin: 'project.scopePlugin' }

interface Props {
  owner: string | null
  /** Skill lancée par « Ouvrir dans Claude » (config.skills.resume). */
  resumeSkill: string
  /** Claude Code absent de la machine : les lancements sont désactivés, avec une explication. */
  claudeMissing: boolean
  onRecheck: () => Promise<void>
  project: ProjectWithGit
  githubUrl: string | null
  pushedAt: string | null
  openPrs: number
  onRefresh: () => void
  onPublished: () => void
}

export function ProjectHeader({ owner, resumeSkill, claudeMissing, onRecheck, project, githubUrl, pushedAt, openPrs, onRefresh, onPublished }: Props) {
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
  const [skills, setSkills] = useState<SkillInfo[] | null>(null)
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState<Notice | Failure | null>(null)
  const g = project.git
  const now = new Date()

  async function toggleSkills() {
    setOpen((o) => !o)
    if (!skills) {
      try {
        setSkills(await api.get<SkillInfo[]>(`/api/projects/${project.id}/skills`))
      } catch (e) {
        setMsg(fail(e))
      }
    }
  }
  async function launch(skill: string) {
    setOpen(false)
    try {
      await api.post(`/api/projects/${project.id}/launch`, { skill })
      setMsg(notice('project.launched', { skill }))
    } catch (e) {
      setMsg(fail(e))
    }
  }
  async function launchResume() {
    setOpen(false)
    try {
      const list = skills ?? (await api.get<SkillInfo[]>(`/api/projects/${project.id}/skills`))
      setSkills(list)
      if (!list.some((s) => s.name === resumeSkill)) {
        setMsg(notice('project.skillNotFound', { skill: resumeSkill }))
        return
      }
    } catch (e) {
      setMsg(fail(e))
      return
    }
    await launch(resumeSkill)
  }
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
        <div className="flex">
          <button className="btn btn-primary" style={{ borderTopRightRadius: 0, borderBottomRightRadius: 0 }} onClick={launchResume} disabled={claudeMissing} title={claudeMissing ? t('claude.missingTip') : t('project.launchWith', { skill: resumeSkill })}>{t('project.openInClaude')}</button>
          <button className="btn btn-primary" style={{ borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderLeft: '1px solid color-mix(in srgb, var(--bg) 66.67%, transparent)' }} onClick={toggleSkills} disabled={claudeMissing} aria-label={t('project.pickSkill')} title={claudeMissing ? t('claude.missingTip') : t('project.pickSkill')}>▾</button>
        </div>
        {open && !claudeMissing && (
          <div className="absolute right-0 top-full z-10 mt-1 w-64">
            {/* Le défilement vit dans le div intérieur : le fond (::before de .card) reste en place. */}
            <div className="card popover" style={{ padding: 8 }}>
              <div className="flex max-h-72 flex-col gap-1 overflow-y-auto">
                {!skills && <div className="skeleton" />}
                {skills?.map((s) => (
                  <button key={s.name} className="side-item" title={s.description} onClick={() => launch(s.name)}>
                    <span>/{s.name}</span>
                    <span className="muted text-xs">{t(SCOPE_LABEL[s.scope])}</span>
                  </button>
                ))}
                {skills?.length === 0 && <div className="muted text-xs">{t('project.noSkills')}</div>}
              </div>
            </div>
          </div>
        )}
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

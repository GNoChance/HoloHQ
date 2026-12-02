import { useState } from 'react'
import type { HomeResume } from '../../../../shared/types'
import { api } from '../../api'
import { ClaudeMissingNote } from '../ClaudeMissing'
import { useT } from '../../i18n/I18n'
import { fail, noticeText, notice, type Failure, type Notice } from '../../i18n/errorText'

interface Props {
  resume: HomeResume | null
  resumeSkill: string
  /** Claude Code absent : bouton désactivé, avec une explication. */
  claudeMissing: boolean
  onRecheck: () => Promise<void>
}

export function ResumePanel({ resume, resumeSkill, claudeMissing, onRecheck }: Props) {
  const t = useT()
  const [msg, setMsg] = useState<Notice | Failure | null>(null)
  async function launch(id: string) {
    setMsg(null)
    try {
      await api.post(`/api/projects/${id}/launch`, { skill: resumeSkill })
      setMsg(notice('project.launched', { skill: resumeSkill }))
    } catch (e) {
      setMsg(fail(e))
    }
  }
  return (
    <section className="card home-panel">
      <div className="label">{t('home.resume')}{resume ? ` · ${resume.name}` : ''}</div>
      {!resume ? (
        <div className="muted">{t('resume.nothing')}</div>
      ) : (
        <>
          {resume.hasJournal ? (
            <>
              {resume.fait && <div>{t('resume.done')} {resume.fait}</div>}
              {resume.prochaine && <div style={{ color: 'var(--c2)' }}>{t('resume.next')} {resume.prochaine}</div>}
            </>
          ) : (
            <>
              {resume.lastSubject && <div>{t('resume.lastCommit')} {resume.lastSubject}</div>}
              <div className="muted">{t('resume.noJournal')}</div>
            </>
          )}
          <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => launch(resume.projectId)} disabled={claudeMissing} title={claudeMissing ? t('claude.missingTip') : undefined}>{t('resume.open')}</button>
          {claudeMissing && (
            <div style={{ marginTop: 6 }}>
              <ClaudeMissingNote onRecheck={onRecheck} />
            </div>
          )}
          {msg && <div className="text-xs" style={{ color: 'var(--c)', marginTop: 6 }} role="status">{noticeText(msg, t)}</div>}
        </>
      )}
    </section>
  )
}

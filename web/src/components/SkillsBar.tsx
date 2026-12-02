import { useEffect, useState } from 'react'
import type { SkillInfo } from '../../../shared/types'
import { api } from '../api'
import { useT } from '../i18n/I18n'
import { errorText, fail, notice, noticeText, type Failure, type Notice } from '../i18n/errorText'

/** Lancements directs d'une skill ; désactivés (avec infobulle) si Claude Code est absent. */
export function SkillsBar({ projectId, claudeMissing }: { projectId: string; claudeMissing: boolean }) {
  const t = useT()
  const [skills, setSkills] = useState<SkillInfo[] | null>(null)
  const [err, setErr] = useState<Failure | null>(null)
  const [msg, setMsg] = useState<Notice | Failure | null>(null)

  useEffect(() => {
    let alive = true
    api
      .get<SkillInfo[]>(`/api/projects/${projectId}/skills`)
      .then((s) => alive && setSkills(s))
      .catch((e: unknown) => alive && setErr(fail(e)))
    return () => {
      alive = false
    }
  }, [projectId])

  async function launch(skill: string) {
    setMsg(null)
    try {
      await api.post(`/api/projects/${projectId}/launch`, { skill })
      setMsg(notice('project.launched', { skill }))
    } catch (e) {
      setMsg(fail(e))
    }
  }

  return (
    <section className="card">
      <div className="label">{t('skills.title')}</div>
      <div className="flex flex-wrap items-center gap-2">
        {err && <span className="err text-xs">{errorText(err.error, t)}</span>}
        {!skills && !err && <div className="skeleton" style={{ width: 200 }} />}
        {skills?.map((s) => (
          <button key={s.name} className="btn" title={claudeMissing ? t('claude.missingTip') : s.description} disabled={claudeMissing} onClick={() => launch(s.name)}>/{s.name}</button>
        ))}
        {skills?.length === 0 && <span className="muted text-xs">{t('skills.none')}</span>}
        {msg && <span className="text-xs" style={{ color: 'var(--cyan)' }}>{noticeText(msg, t)}</span>}
      </div>
    </section>
  )
}

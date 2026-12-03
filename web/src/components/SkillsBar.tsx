import { Fragment, useEffect, useState } from 'react'
import type { SkillInfo } from '../../../shared/types'
import { api } from '../api'
import { useT } from '../i18n/I18n'
import { errorText, fail, notice, noticeText, type Failure } from '../i18n/errorText'
import { useLaunch } from '../lib/useLaunch'

/** Ordre d'affichage : les skills du projet, puis (après un séparateur) les globales et celles des plugins. */
const SCOPE_ORDER: Record<SkillInfo['scope'], number> = { projet: 0, global: 1, plugin: 2 }

/** Lancements directs d'une skill, puis « + Nouvelle skill » ; désactivés (avec infobulle) si Claude Code est absent. */
export function SkillsBar({ projectId, claudeMissing }: { projectId: string; claudeMissing: boolean }) {
  const t = useT()
  const [skills, setSkills] = useState<SkillInfo[] | null>(null)
  const [err, setErr] = useState<Failure | null>(null)
  const { launching, msg, run, post } = useLaunch(projectId)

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

  // Un lancement à la fois : boutons désactivés tant que la requête est en cours.
  const launch = (skill: string) => run(async () => void (await post({ skill }, notice('project.launched', { skill }))))
  const newSkill = () => run(async () => void (await post({ newSkill: true }, notice('skills.newSkillLaunched'))))

  // Tri stable : l'ordre du serveur est gardé à l'intérieur de chaque portée.
  const sorted = skills ? [...skills].sort((a, b) => SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope]) : null

  return (
    <section className="card">
      <div className="label">{t('skills.title')}</div>
      <div className="flex flex-wrap items-center gap-2">
        {err && <span className="err text-xs">{errorText(err.error, t)}</span>}
        {!skills && !err && <div className="skeleton" style={{ width: 200 }} />}
        {sorted?.map((s, i) => (
          <Fragment key={s.name}>
            {s.scope !== 'projet' && sorted[i - 1]?.scope === 'projet' && <span className="muted" aria-hidden>│</span>}
            <button className="btn" title={claudeMissing ? t('claude.missingTip') : s.description} disabled={claudeMissing || launching} onClick={() => void launch(s.name)}>/{s.name}</button>
          </Fragment>
        ))}
        {skills?.length === 0 && <span className="muted text-xs">{t('skills.none')}</span>}
        <button className="btn btn-dashed" title={claudeMissing ? t('claude.missingTip') : t('skills.newSkillTip')} disabled={claudeMissing || launching} onClick={() => void newSkill()}>{t('skills.newSkill')}</button>
        {msg && <span className="text-xs" style={{ color: 'var(--cyan)' }}>{noticeText(msg, t)}</span>}
      </div>
    </section>
  )
}

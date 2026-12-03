import { useState } from 'react'
import type { ProjectDetail } from '../../../shared/types'
import { api } from '../api'
import type { ProjectWithGit } from './Sidebar'
import { SprintRing } from './SprintRing'
import { useLang, useT } from '../i18n/I18n'
import { errorText, fail, type Failure } from '../i18n/errorText'
import { fmtDate } from '../lib/time'

/** Tickets ouverts montrés en mode compact. */
const COMPACT = 3

interface Props {
  project: ProjectWithGit
  detail: ProjectDetail | null | undefined
  noRepo: boolean
  error: Failure | null
  onChanged: () => void
}

export function SprintCard({ project, detail, noRepo, error, onChanged }: Props) {
  const t = useT()
  const lang = useLang()
  const [form, setForm] = useState(false)
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<Failure | null>(null)
  // Compact par défaut : l'anneau et les 3 prochains tickets ouverts ; « + N ▾ » déplie la liste complète.
  const [expanded, setExpanded] = useState(false)

  async function create() {
    if (!title.trim()) return
    setBusy(true)
    setErr(null)
    try {
      await api.post(`/api/projects/${project.id}/sprints`, { title: title.trim(), dueOn: due || undefined })
      setForm(false)
      setTitle('')
      setDue('')
      onChanged()
    } catch (e) {
      setErr(fail(e))
    } finally {
      setBusy(false)
    }
  }

  const s = detail?.sprint
  let heading = t('sprint.title')
  let body
  if (error) body = <div className="err">{errorText(error.error, t)}</div>
  else if (detail === undefined) body = <><div className="skeleton" /><div className="skeleton" style={{ width: '60%' }} /><div className="skeleton" style={{ width: '80%' }} /></>
  else if (s) {
    const total = s.open + s.closed
    heading = t('sprint.titleNamed', { title: s.title, closed: s.closed, total })
    const compact = s.issues.filter((i) => i.state === 'OPEN').slice(0, COMPACT)
    const shown = expanded ? s.issues : compact
    body = (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-4">
        <SprintRing closed={s.closed} total={total} />
        <ul className="m-0 flex min-w-0 flex-1 list-none flex-col gap-1 p-0">
          {shown.map((i) => (
            <li key={i.number} className="truncate">
              {i.state === 'CLOSED' ? '☑' : '☐'}{' '}
              <a href={i.url} target="_blank" rel="noreferrer" style={i.state === 'CLOSED' ? { opacity: 0.6 } : undefined}>#{i.number}</a> {i.title}
            </li>
          ))}
          {s.issues.length === 0 && <li className="muted">{t('sprint.noIssues')}</li>}
          {s.issues.length > compact.length && (
            <li>
              <button className="thread-act" aria-expanded={expanded} onClick={() => setExpanded((x) => !x)}>
                {expanded ? t('sprint.less') : t('sprint.more', { count: s.issues.length - compact.length })}
              </button>
            </li>
          )}
        </ul>
        </div>
        {/* Les bugs ouverts sont comptés dans « À traiter ». */}
        {s.dueOn && <div className="muted text-xs">{t('sprint.due', { date: fmtDate(s.dueOn, lang) })}</div>}
      </div>
    )
  } else if (noRepo) {
    body = <div className="muted">{t('sprint.noRepo')}</div>
  } else {
    body = (
      <div className="flex flex-col gap-2">
        <div className="muted">{t('sprint.none')}</div>
        {!form ? (
          <div><button className="btn" onClick={() => setForm(true)}>{t('sprint.create')}</button></div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input type="text" placeholder={t('sprint.titlePlaceholder')} value={title} onChange={(e) => setTitle(e.target.value)} />
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            <button className="btn btn-primary" disabled={busy || !title.trim()} onClick={create}>{t('sprint.createSubmit')}</button>
            <button className="btn" onClick={() => setForm(false)}>{t('dialog.cancel')}</button>
          </div>
        )}
        {err && <div className="err text-xs">{errorText(err.error, t)}</div>}
      </div>
    )
  }

  return (
    <section className="card">
      <div className="label">{heading}</div>
      {body}
    </section>
  )
}

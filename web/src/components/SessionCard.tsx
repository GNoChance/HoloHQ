import { useEffect, useState } from 'react'
import type { Lang, ProjectDetail } from '../../../shared/types'
import { api } from '../api'
import type { ProjectWithGit } from './Sidebar'
import { useLang, useT } from '../i18n/I18n'
import { errorText, fail, type Failure } from '../i18n/errorText'

export function fmtDate(iso: string, lang: Lang): string {
  return new Date(iso).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short' })
}

interface Props {
  project: ProjectWithGit
  detail: ProjectDetail | null | undefined // undefined = chargement
  noRepo: boolean
  error: Failure | null
  onChanged: () => void
}

export function SessionCard({ project, detail, noRepo, error, onChanged }: Props) {
  const t = useT()
  const lang = useLang()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<Failure | null>(null)
  const [commits, setCommits] = useState<Array<{ hash: string; date: string; subject: string }> | null>(null)

  useEffect(() => {
    let alive = true
    setCommits(null)
    api
      .get<Array<{ hash: string; date: string; subject: string }>>(`/api/projects/${project.id}/commits`)
      .then((c) => alive && setCommits(c))
      .catch(() => alive && setCommits([]))
    return () => {
      alive = false
    }
  }, [project.id])

  async function create() {
    setBusy(true)
    setErr(null)
    try {
      await api.post(`/api/projects/${project.id}/journal`)
      onChanged()
    } catch (e) {
      setErr(fail(e))
    } finally {
      setBusy(false)
    }
  }

  let body
  const last = detail?.journal?.last
  if (error) body = <div className="err">{errorText(error.error, t)}</div>
  else if (detail === undefined) body = <><div className="skeleton" /><div className="skeleton" style={{ width: '70%' }} /><div className="skeleton" style={{ width: '50%' }} /></>
  else if (last) {
    body = (
      <div className="flex flex-col gap-2">
        <div><b>{t('session.done')}</b> {last.fait || '—'}</div>
        <div><b>{t('session.remaining')}</b> {last.reste || '—'}</div>
        <div><b>{t('session.next')}</b> {last.prochaine || '—'}</div>
        {detail?.journal && <a className="text-xs" href={detail.journal.url} target="_blank" rel="noreferrer">{t('session.viewJournal')}</a>}
      </div>
    )
  } else if (detail?.journal) {
    body = (
      <div className="flex flex-col gap-2">
        <div className="muted text-xs">{t('session.journalEmpty')}</div>
        <a className="text-xs" href={detail.journal.url} target="_blank" rel="noreferrer">{t('session.viewJournal')}</a>
      </div>
    )
  } else {
    body = (
      <div className="flex flex-col gap-2">
        <div className="muted text-xs">{t('session.noJournal')}</div>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {!commits && <li className="skeleton" />}
          {commits?.length === 0 && <li className="muted">{t('session.noCommits')}</li>}
          {commits?.map((c) => (
            <li key={c.hash} className="truncate">
              <span className="muted">{c.hash}</span> {c.subject}
            </li>
          ))}
        </ul>
        {noRepo ? (
          <div className="muted text-xs">{t('session.noRepo')}</div>
        ) : (
          <div>
            <button className="btn" disabled={busy} onClick={create}>{t('session.createJournal')}</button>
            {err && <span className="err ml-2 text-xs">{errorText(err.error, t)}</span>}
          </div>
        )}
      </div>
    )
  }

  return (
    <section className="card">
      <div className="label">{last ? t('session.titleDate', { date: fmtDate(last.date, lang) }) : t('session.title')}</div>
      {body}
    </section>
  )
}

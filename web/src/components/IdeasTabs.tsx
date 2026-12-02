import { useState } from 'react'
import type { Idea, ProjectDetail } from '../../../shared/types'
import { api } from '../api'
import { NO_THEME } from '../../../shared/ideas'
import { IdeaDialog } from './IdeaDialog'
import { Matrix } from './Matrix'
import { MindMap } from './MindMap'
import type { ProjectWithGit } from './Sidebar'
import { useT } from '../i18n/I18n'
import { errorText, fail, notice, noticeText, type Failure, type Notice } from '../i18n/errorText'

interface Props {
  project: ProjectWithGit
  detail: ProjectDetail | null | undefined
  noRepo: boolean
  error: Failure | null
  onChanged: () => void
}

export function IdeasTabs({ project, detail, noRepo, error, onChanged }: Props) {
  const t = useT()
  const [tab, setTab] = useState<'map' | 'matrix'>('map')
  const [adding, setAdding] = useState(false)
  const [sel, setSel] = useState<Idea | null>(null)
  const [msg, setMsg] = useState<{ text: Notice | Failure; err: boolean } | null>(null)

  async function toSprint(i: Idea) {
    try {
      const r = await api.post<{ sprint: string }>(`/api/projects/${project.id}/issues/${i.number}/sprint`)
      setMsg({ text: notice('ideas.addedToSprint', { number: i.number, sprint: r.sprint }), err: false })
      setSel(null)
      onChanged()
    } catch (e) {
      setMsg({ text: fail(e), err: true })
    }
  }

  const ideas = detail?.ideas
  let body
  if (error) body = <div className="err">{errorText(error.error, t)}</div>
  else if (noRepo) body = <div className="muted">{t('ideas.noRepo')}</div>
  else if (!ideas) body = <><div className="skeleton" /><div className="skeleton" style={{ width: '70%' }} /></>
  else if (tab === 'map') body = <MindMap projectName={project.name} ideas={ideas} selected={sel?.number ?? null} onSelect={setSel} />
  else body = <Matrix projectId={project.id} ideas={ideas} selected={sel?.number ?? null} onSelect={setSel} onChanged={onChanged} />

  const tabBtn = (id: 'map' | 'matrix', label: string) => (
    <button className={`btn ${tab === id ? 'btn-primary' : ''}`} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
  )

  return (
    <section className="card">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2" role="tablist">
          {tabBtn('map', t('ideas.tabMap'))}
          {tabBtn('matrix', t('ideas.tabMatrix'))}
        </div>
        <button className="btn" disabled={noRepo || !!error || !ideas} onClick={() => setAdding(true)}>{t('ideas.add')}</button>
      </div>
      {body}
      {sel && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border p-2" style={{ borderColor: 'var(--accent)' }}>
          <b className="truncate">#{sel.number} {sel.title}</b>
          <span className="flex-1" />
          <a className="btn" href={sel.url} target="_blank" rel="noreferrer">{t('ideas.openOnGithub')}</a>
          <button className="btn btn-primary" onClick={() => toSprint(sel)}>{t('ideas.toSprint')}</button>
          <button className="btn" aria-label={t('dialog.close')} onClick={() => setSel(null)}>✕</button>
        </div>
      )}
      {msg && <div className={`mt-2 text-xs ${msg.err ? 'err' : ''}`} style={msg.err ? undefined : { color: 'var(--ok)' }}>{noticeText(msg.text, t)}</div>}
      {adding && <IdeaDialog projectId={project.id} themes={[...new Set((ideas ?? []).map((i) => i.theme))].filter((th) => th !== NO_THEME)} onClose={() => setAdding(false)} onCreated={onChanged} />}
    </section>
  )
}

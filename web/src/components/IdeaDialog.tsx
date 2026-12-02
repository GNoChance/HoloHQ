import { useState } from 'react'
import type { Effort, Impact } from '../../../shared/types'
import { api } from '../api'
import { ConfirmDialog } from './ConfirmDialog'
import { useT } from '../i18n/I18n'
import { errorText, fail, type Failure } from '../i18n/errorText'

interface Props {
  projectId: string
  themes: string[]
  onClose: () => void
  onCreated: () => void
}

export function IdeaDialog({ projectId, themes, onClose, onCreated }: Props) {
  const t = useT()
  const [title, setTitle] = useState('')
  const [theme, setTheme] = useState('')
  const [effort, setEffort] = useState<Effort | ''>('')
  const [impact, setImpact] = useState<Impact | ''>('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<Failure | null>(null)
  const badTheme = theme.includes(',')

  async function submit() {
    setBusy(true)
    setErr(null)
    try {
      await api.post(`/api/projects/${projectId}/ideas`, { title: title.trim(), theme: theme.trim() || undefined, effort: effort || undefined, impact: impact || undefined })
      onCreated()
      onClose()
    } catch (e) {
      setErr(fail(e))
      setBusy(false)
    }
  }

  return (
    <ConfirmDialog title={t('ideas.newTitle')} confirmLabel={t('ideas.addSubmit')} busy={busy} error={err ? errorText(err.error, t) : null} disabled={!title.trim() || badTheme} onConfirm={submit} onCancel={onClose}>
      <label className="flex flex-col gap-1 text-xs">
        {t('ideas.titleLabel')}
        <input type="text" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('ideas.titlePlaceholder')} />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        {t('ideas.themeLabel')}
        <input type="text" list="holohq-themes" value={theme} onChange={(e) => setTheme(e.target.value)} placeholder={t('ideas.noTheme')} />
        <datalist id="holohq-themes">{themes.map((name) => <option key={name} value={name} />)}</datalist>
        {badTheme && <span className="err">{t('ideas.noComma')}</span>}
      </label>
      <div className="flex gap-3">
        <label className="flex flex-1 flex-col gap-1 text-xs">
          {t('matrix.effort')}
          <select value={effort} onChange={(e) => setEffort(e.target.value as Effort | '')}>
            <option value="">—</option>
            <option value="S">{t('ideas.effortS')}</option>
            <option value="M">{t('ideas.effortM')}</option>
            <option value="L">{t('ideas.effortL')}</option>
          </select>
        </label>
        <label className="flex flex-1 flex-col gap-1 text-xs">
          {t('matrix.impact')}
          <select value={impact} onChange={(e) => setImpact(e.target.value as Impact | '')}>
            <option value="">—</option>
            <option value="high">{t('matrix.high')}</option>
            <option value="medium">{t('matrix.medium')}</option>
            <option value="low">{t('matrix.low')}</option>
          </select>
        </label>
      </div>
    </ConfirmDialog>
  )
}

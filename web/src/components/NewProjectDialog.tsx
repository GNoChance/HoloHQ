import { useState } from 'react'
import type { LocalProject, NewProjectResult } from '../../../shared/types'
import { api } from '../api'
import { ConfirmDialog } from './ConfirmDialog'
import { useT } from '../i18n/I18n'
import { bodyErrorText, errorText, fail, type Failure } from '../i18n/errorText'
import type { ApiErrorBody } from '../../../shared/errors'

export const NAME_RE = /^[a-z0-9][a-z0-9-]{0,62}$/

interface Props {
  root: string
  /** Séparateur de chemin du système qui fait tourner le serveur. */
  sep: string
  /** Skill lancée dans le terminal après la création (config.skills.kickoff). */
  kickoffSkill: string
  onClose: () => void
  onCreated: (p: LocalProject) => void
}

export function NewProjectDialog({ root, sep, kickoffSkill, onClose, onCreated }: Props) {
  const t = useT()
  const [name, setName] = useState('')
  const [isPublic, setPublic] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<Failure | null>(null)
  /** Projet créé mais terminal non ouvert : la boîte reste ouverte pour le dire. */
  const [launchError, setLaunchError] = useState<ApiErrorBody | null>(null)
  const valid = NAME_RE.test(name)

  async function submit() {
    setBusy(true)
    setErr(null)
    try {
      const { launchError: le, ...project } = await api.post<NewProjectResult>('/api/new-project', { name, isPublic })
      onCreated(project)
      if (le) {
        setLaunchError(le)
        setBusy(false)
      } else {
        onClose()
      }
    } catch (e) {
      setErr(fail(e))
      setBusy(false)
    }
  }

  if (launchError) {
    return (
      <ConfirmDialog title={t('newProject.title')} confirmLabel={t('dialog.close')} onConfirm={onClose} onCancel={onClose}>
        <div className="text-xs">
          {t('newProject.createdA')} <b>{name}</b> {t('newProject.createdB')} {bodyErrorText(launchError, t)}
        </div>
      </ConfirmDialog>
    )
  }

  return (
    <ConfirmDialog title={t('newProject.title')} confirmLabel={t('newProject.submit')} busy={busy} error={err ? errorText(err.error, t) : null} disabled={!valid} onConfirm={submit} onCancel={onClose}>
      <label className="flex flex-col gap-1 text-xs">
        {t('newProject.name')}
        <input type="text" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t('newProject.namePlaceholder')} aria-invalid={name !== '' && !valid} />
        {name !== '' && !valid && <span className="err">{t('newProject.nameInvalid')}</span>}
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} /> {t('newProject.public')}
      </label>
      <div className="muted text-xs">
        {t('newProject.createsFolder')} <b>{root}{sep}{name || '…'}</b> {t('newProject.andRepo')} <b>{isPublic ? t('dialog.public') : t('dialog.private')}</b>{t('newProject.thenTerminal', { skill: kickoffSkill })}
      </div>
    </ConfirmDialog>
  )
}

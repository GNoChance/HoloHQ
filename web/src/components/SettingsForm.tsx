import { useState } from 'react'
import type { ConfigInfo, Lang, SkillsConfig } from '../../../shared/types'
import { api } from '../api'
import { useT } from '../i18n/I18n'
import { fail, noticeText, notice, type Failure, type Notice } from '../i18n/errorText'
import type { Key } from '../i18n/en'
import { DEFAULT_APPEARANCE, type Appearance } from '../../../shared/themes'
import { ThemePicker } from './ThemePicker'

/** Réglages modifiables ; `terminal` vide = terminal par défaut (envoyé null). */
export interface ConfigDraft {
  roots: string[]
  projectsRoot: string
  language: Lang
  editorCommand: string
  terminal: string
  skills: SkillsConfig
  /** Dossiers exclus, un par ligne (texte brut de la zone de saisie). */
  exclude: string
  labelSet: Lang
  /** Thème et effets : appliqués tout de suite en aperçu, enregistrés avec le reste. */
  appearance: Appearance
}

export function draftFrom(info: ConfigInfo, firstRun: boolean): ConfigDraft {
  // Au premier lancement, on propose les dossiers trouvés sur la machine.
  const roots = firstRun && info.suggestedRoots.length > 0 ? info.suggestedRoots : info.roots
  // Ensuite, la valeur enregistrée est montrée telle quelle, même hors des dossiers scannés (signalé, jamais déplacée en silence).
  const proposed = roots.includes(info.projectsRoot) ? info.projectsRoot : (roots[0] ?? info.projectsRoot)
  return {
    roots,
    projectsRoot: firstRun ? proposed : info.projectsRoot,
    language: info.language,
    editorCommand: info.editorCommand,
    terminal: info.terminal ?? '',
    skills: info.skills,
    exclude: info.exclude.join('\n'),
    labelSet: info.labelSet,
    appearance: info.appearance ?? DEFAULT_APPEARANCE,
  }
}

/** Corps de POST /api/config. */
export function draftToBody(d: ConfigDraft, firstRun = false): Record<string, unknown> {
  return {
    // Premier lancement : les labels suivent la langue. Ensuite, le choix existant est conservé.
    labelSet: firstRun ? d.language : d.labelSet,
    exclude: d.exclude.split('\n').map((l) => l.trim()).filter(Boolean),
    projectsRoot: d.projectsRoot,
    roots: d.roots,
    language: d.language,
    editorCommand: d.editorCommand.trim() || undefined,
    terminal: d.terminal.trim() || null,
    skills: d.skills,
    // Toujours avec les couleurs Perso connues : le serveur remplace l'apparence entière.
    appearance: d.appearance,
  }
}

export const draftValid = (d: ConfigDraft): boolean => d.roots.length > 0 && d.roots.includes(d.projectsRoot)

const SKILL_LABELS: [keyof SkillsConfig, Key][] = [
  ['resume', 'settings.skillResume'],
  ['wrapUp', 'settings.skillWrapUp'],
  ['kickoff', 'settings.skillKickoff'],
]

interface Props {
  info: ConfigInfo
  draft: ConfigDraft
  onChange: (d: ConfigDraft) => void
  /** Ajoute éditeur, terminal et noms de skills (fenêtre Réglages). */
  advanced?: boolean
}

/** Compte, dossiers, langue, thème (étape 2 de l'accueil) ; plus éditeur, terminal et skills en mode avancé. */
export function SettingsForm({ info, draft, onChange, advanced }: Props) {
  const t = useT()
  const [adding, setAdding] = useState('')
  // Dossiers connus : ceux de la machine, ceux du brouillon et ceux ajoutés puis décochés.
  const [known, setKnown] = useState<string[]>(() => [...new Set([...info.suggestedRoots, ...info.roots, ...draft.roots, ...(draft.projectsRoot ? [draft.projectsRoot] : [])])])
  const set = (patch: Partial<ConfigDraft>) => onChange({ ...draft, ...patch })
  const outside = draft.projectsRoot !== '' && !draft.roots.includes(draft.projectsRoot)

  const toggle = (path: string, on: boolean) => {
    const roots = on ? [...draft.roots, path] : draft.roots.filter((r) => r !== path)
    // Le dossier des nouveaux projets ne change que si on décoche celui-là (ou s'il n'y en avait pas).
    const keep = draft.projectsRoot !== '' && !(!on && path === draft.projectsRoot)
    set({ roots, projectsRoot: keep ? draft.projectsRoot : (roots[0] ?? '') })
  }
  const add = () => {
    const path = adding.trim()
    if (!path) return
    if (!known.includes(path)) setKnown([...known, path])
    if (!draft.roots.includes(path)) toggle(path, true)
    setAdding('')
  }

  return (
    <div className="flex flex-col gap-4 text-sm">
      <div>
        <div className="label">{t('settings.account')}</div>
        <div className="mt-1">
          {info.owner ? <b style={{ color: 'var(--ok)' }}>{info.owner}</b> : <span style={{ color: 'var(--warn)' }}>{t('settings.notConnected')}</span>}
          {!info.owner && <span className="muted text-xs"> · {t('settings.ghHint')}</span>}
        </div>
      </div>

      <fieldset className="flex flex-col gap-1" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label">{t('settings.roots')}</legend>
        {known.length === 0 && <div className="muted text-xs">{t('settings.noRoots')}</div>}
        {known.map((r) => (
          <label key={r} className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={draft.roots.includes(r)} onChange={(e) => toggle(r, e.target.checked)} />
            <span className="mono break-all">{r}</span>
          </label>
        ))}
        <div className="mt-1 flex gap-2">
          <input
            type="text"
            className="min-w-0 flex-1"
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                add()
              }
            }}
            placeholder={t('settings.rootPlaceholder')}
            aria-label={t('settings.addAria')}
          />
          <button type="button" className="btn" onClick={add} disabled={!adding.trim()}>{t('settings.add')}</button>
        </div>
      </fieldset>

      <label className="flex flex-col gap-1 text-xs">
        <span className="label">{t('settings.newProjectsRoot')}</span>
        <select value={draft.projectsRoot} onChange={(e) => set({ projectsRoot: e.target.value })} disabled={draft.roots.length === 0} aria-invalid={outside}>
          {outside && <option value={draft.projectsRoot}>{draft.projectsRoot}</option>}
          {draft.roots.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        {draft.roots.length === 0 && <span className="err">{t('settings.checkOne')}</span>}
        {outside && draft.roots.length > 0 && <span className="err">{t('settings.outsideRoots')}</span>}
      </label>

      <label className="flex flex-col gap-1 text-xs">
        <span className="label">{t('settings.language')}</span>
        <select value={draft.language} onChange={(e) => set({ language: e.target.value as Lang })}>
          <option value="fr">{t('settings.langFr')}</option>
          <option value="en">{t('settings.langEn')}</option>
        </select>
      </label>

      <ThemePicker value={draft.appearance} onChange={(appearance) => set({ appearance })} />

      {advanced && (
        <>
          <label className="flex flex-col gap-1 text-xs">
            <span className="label">{t('settings.editor')}</span>
            <input type="text" value={draft.editorCommand} onChange={(e) => set({ editorCommand: e.target.value })} placeholder="code" />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="label">{t('settings.terminal')}</span>
            <input type="text" value={draft.terminal} onChange={(e) => set({ terminal: e.target.value })} placeholder={t('settings.terminalDefault')} />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="label">{t('settings.exclude')}</span>
            <textarea rows={3} value={draft.exclude} onChange={(e) => set({ exclude: e.target.value })} spellCheck={false} />
            <span className="muted">{t('settings.excludeHelp')}</span>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="label">{t('settings.labelSet')}</span>
            <select value={draft.labelSet} onChange={(e) => set({ labelSet: e.target.value as Lang })}>
              <option value="fr">{t('settings.langFr')}</option>
              <option value="en">{t('settings.langEn')}</option>
            </select>
            <span className="muted">{t('settings.labelSetHelp')}</span>
          </label>
          {SKILL_LABELS.map(([key, labelKey]) => (
            <label key={key} className="flex flex-col gap-1 text-xs">
              <span className="label">{t(labelKey)}</span>
              <input type="text" value={draft.skills[key]} onChange={(e) => set({ skills: { ...draft.skills, [key]: e.target.value } })} />
            </label>
          ))}
          <AutostartControl />
        </>
      )}
    </div>
  )
}

/** Active ou retire le démarrage auto ; l'état actuel n'est pas connu, d'où deux boutons et une confirmation avant chaque appel. */
function AutostartControl() {
  const t = useT()
  const [asking, setAsking] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<Notice | Failure | null>(null)
  async function apply(enabled: boolean) {
    setBusy(true)
    setMsg(null)
    try {
      await api.post('/api/autostart', { enabled })
      setMsg(notice(enabled ? 'settings.autostartOn' : 'settings.autostartOff'))
    } catch (e) {
      setMsg(fail(e))
    } finally {
      setBusy(false)
      setAsking(null)
    }
  }
  return (
    <div className="flex flex-col gap-1 text-xs">
      <span className="label">{t('settings.autostart')}</span>
      {asking === null ? (
        <div className="flex gap-2">
          <button type="button" className="btn" onClick={() => setAsking(true)}>{t('settings.autostartEnable')}</button>
          <button type="button" className="btn" onClick={() => setAsking(false)}>{t('settings.autostartDisable')}</button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <span>{t(asking ? 'settings.autostartAskOn' : 'settings.autostartAskOff')}</span>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void apply(asking)}>{busy ? '…' : t('settings.autostartConfirm')}</button>
          <button type="button" className="btn" disabled={busy} onClick={() => setAsking(null)}>{t('dialog.cancel')}</button>
        </div>
      )}
      {msg && <span className={'key' in msg ? 'muted' : 'err'} role="status">{noticeText(msg, t)}</span>}
    </div>
  )
}

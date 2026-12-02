import { useState } from 'react'
import type { ConfigInfo, ToolsInfo } from '../../../shared/types'
import { api } from '../api'
import { finishWelcome } from '../lib/finishWelcome'
import { draftFrom, draftToBody, draftValid, SettingsForm, type ConfigDraft } from './SettingsForm'
import { I18nProvider, useT, type T } from '../i18n/I18n'
import { errorText, fail, type Failure } from '../i18n/errorText'
import type { Key } from '../i18n/en'
import { useAppearancePreview } from '../theme/ThemeProvider'

const SKILL_COMMANDS = ['/plugin marketplace add GNoChance/HoloHQ', '/plugin install holohq@holohq']
const STEP_KEYS: Key[] = ['welcome.stepTools', 'welcome.stepAccount', 'welcome.stepSkills']
const GH_URL = 'https://cli.github.com'
const CLAUDE_URL = 'https://docs.claude.com/claude-code'

interface ToolRow { key: string; label: string; ok: boolean; help: React.ReactNode }

function installHelp(platform: string, win: string, mac: string, linux: React.ReactNode): React.ReactNode {
  if (platform === 'win32') return <code>{win}</code>
  if (platform === 'darwin') return <code>{mac}</code>
  return linux
}

function toolRows(tools: ToolsInfo, platform: string, t: T): ToolRow[] {
  return [
    {
      key: 'git',
      label: 'Git',
      ok: tools.git,
      help: installHelp(platform, 'winget install --id Git.Git', 'brew install git', <span>{t('welcome.installLinux')}</span>),
    },
    {
      key: 'gh',
      label: 'GitHub CLI (gh)',
      ok: tools.gh,
      help: installHelp(platform, 'winget install --id GitHub.cli', 'brew install gh', <a href={GH_URL} target="_blank" rel="noreferrer">{GH_URL}</a>),
    },
    { key: 'auth', label: t('welcome.ghLogin'), ok: tools.ghAuth, help: <code>gh auth login</code> },
    { key: 'claude', label: 'Claude Code', ok: tools.claude, help: <a href={CLAUDE_URL} target="_blank" rel="noreferrer">{CLAUDE_URL}</a> },
  ]
}

function CopyLine({ text }: { text: string }) {
  const t = useT()
  const [done, setDone] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setDone(true)
      setTimeout(() => setDone(false), 1500)
    } catch {
      /* presse-papiers indisponible : la commande reste sélectionnable */
    }
  }
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 break-all text-xs" style={{ background: 'color-mix(in srgb, var(--bg) 80%, transparent)', border: '1px solid var(--line)', padding: '6px 8px' }}>{text}</code>
      <button type="button" className="btn" onClick={() => void copy()}>{done ? t('welcome.copied') : t('welcome.copy')}</button>
    </div>
  )
}

interface Props {
  info: ConfigInfo
  /** Appelé après l'enregistrement : l'app recharge la config et les projets. */
  onDone: (autostartError?: Failure) => void
  /** Relance la détection des outils et du compte, sans attendre le cache. */
  onRecheck: () => Promise<void>
}

/** Premier lancement : outils, compte et dossiers, skills. La langue et le thème choisis à l'étape 2 s'appliquent tout de suite (aperçu, avant l'enregistrement). */
export function Welcome({ info, onDone, onRecheck }: Props) {
  const [draft, setDraft] = useState(() => draftFrom(info, true))
  return (
    <I18nProvider lang={draft.language}>
      <WelcomeSteps info={info} draft={draft} setDraft={setDraft} onDone={onDone} onRecheck={onRecheck} />
    </I18nProvider>
  )
}

function WelcomeSteps({ info, draft, setDraft, onDone, onRecheck }: Props & { draft: ConfigDraft; setDraft: (d: ConfigDraft) => void }) {
  const t = useT()
  const [checking, setChecking] = useState(false)
  async function recheck() {
    setChecking(true)
    try {
      await onRecheck()
    } finally {
      setChecking(false)
    }
  }
  const [step, setStep] = useState(1)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<Failure | null>(null)
  // Décochée par défaut : rien n'est écrit chez l'utilisateur sans ce clic.
  const [autostart, setAutostart] = useState(false)
  // Thème choisi à l'étape 2 : aperçu sur toute la page, gardé une fois la config enregistrée.
  const preview = useAppearancePreview(draft.appearance)

  async function finish() {
    setBusy(true)
    setErr(null)
    const r = await finishWelcome(api.post, draftToBody(draft, true), autostart)
    if (!r.saved) {
      setErr(fail(r.error))
      setBusy(false)
      return
    }
    preview.keep()
    // La config est enregistrée : un échec du démarrage auto ne retient pas l'écran, l'accueil l'affiche.
    onDone('autostartError' in r ? fail(r.autostartError) : undefined)
  }

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-6">
      <div className="card flex w-full max-w-xl flex-col gap-4" style={{ padding: 24 }}>
        <div>
          <div className="hud-title text-2xl font-bold">{t('welcome.title')}</div>
          <div className="muted mt-1 text-xs">{t('welcome.step', { step, name: t(STEP_KEYS[step - 1]) })}</div>
        </div>
        {info.configError && (
          <div className="err text-xs">{t('welcome.configUnreadable', { detail: info.configError })}</div>
        )}

        {step === 1 && (
          <div className="flex flex-col gap-3">
            {!info.tools && <div className="muted text-xs">{t('welcome.checkingTools')}</div>}
            {info.tools && toolRows(info.tools, info.platform, t).map((r) => (
              <div key={r.key} className="flex flex-col gap-1 text-sm">
                <div>
                  <span style={{ color: r.ok ? 'var(--ok)' : 'var(--err)' }}>{r.ok ? '✓' : '✕'}</span> {r.label}
                </div>
                {!r.ok && <div className="muted ml-5 text-xs">{r.help}</div>}
              </div>
            ))}
            <div>
              <button type="button" className="btn" onClick={() => void recheck()} disabled={checking}>{checking ? '…' : t('welcome.recheck')}</button>
            </div>
            <div className="muted text-xs">{t('welcome.optional')}</div>
          </div>
        )}

        {step === 2 && <SettingsForm info={info} draft={draft} onChange={setDraft} />}

        {step === 3 && (
          <div className="flex flex-col gap-3 text-sm">
            <div>{t('welcome.skillsIntro')}</div>
            {SKILL_COMMANDS.map((c) => (
              <CopyLine key={c} text={c} />
            ))}
            <div className="muted text-xs">{t('welcome.skillsRequirements')}</div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={autostart} onChange={(e) => setAutostart(e.target.checked)} />
              <span>{t('welcome.autostart')}</span>
            </label>
          </div>
        )}

        {err && <div className="err text-xs">{errorText(err.error, t)}</div>}
        <div className="flex justify-between gap-2">
          <button type="button" className="btn" onClick={() => setStep(step - 1)} disabled={step === 1 || busy}>{t('welcome.back')}</button>
          {step < 3 ? (
            <button type="button" className="btn btn-primary" onClick={() => setStep(step + 1)} disabled={step === 2 && !draftValid(draft)}>{t('welcome.next')}</button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => void finish()} disabled={busy || !draftValid(draft)}>{busy ? '…' : t('welcome.finish')}</button>
          )}
        </div>
      </div>
    </div>
  )
}

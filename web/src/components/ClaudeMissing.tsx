import { useState } from 'react'
import { useT } from '../i18n/I18n'

/** Explication visible sous les boutons désactivés, avec « Revérifier » (relance la détection des outils). */
export function ClaudeMissingNote({ onRecheck }: { onRecheck: () => Promise<void> }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  async function recheck() {
    setBusy(true)
    try {
      await onRecheck()
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--warn)' }} role="note">
      {t('claude.missingNote')}
      <button type="button" className="btn" style={{ padding: '2px 8px', fontSize: 'inherit' }} onClick={() => void recheck()} disabled={busy}>
        {busy ? '…' : t('claude.recheck')}
      </button>
    </span>
  )
}

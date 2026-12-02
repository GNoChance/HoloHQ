import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { useT } from '../i18n/I18n'

interface Props {
  title: string
  children: ReactNode
  confirmLabel: string
  busy?: boolean
  error?: string | null
  disabled?: boolean
  wide?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** Boîte modale native : Échap = annuler. Sert aussi de base aux autres dialogues. */
export function ConfirmDialog({ title, children, confirmLabel, busy, error, disabled, wide, onConfirm, onCancel }: Props) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'holo-dialog wide' : 'holo-dialog'}
      onCancel={(e) => {
        e.preventDefault()
        onCancel()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onCancel()
      }}
    >
      <form
        className="holo-dialog-form flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && !disabled) onConfirm()
        }}
      >
        <div className="text-base font-bold">{title}</div>
        <div className="holo-dialog-body flex flex-col gap-2">{children}</div>
        {error && <div className="err text-xs">{error}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onCancel}>{t('dialog.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={busy || disabled}>{busy ? '…' : confirmLabel}</button>
        </div>
      </form>
    </dialog>
  )
}

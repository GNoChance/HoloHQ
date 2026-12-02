import { useState } from 'react'
import type { Effort, Idea, Impact, Quadrant } from '../../../shared/types'
import { api } from '../api'
import type { Key } from '../i18n/en'
import { useT } from '../i18n/I18n'
import { errorText, fail, type Failure } from '../i18n/errorText'

interface Props {
  projectId: string
  ideas: Idea[]
  selected: number | null
  onSelect: (i: Idea) => void
  onChanged: () => void
}

const CELLS: Array<{ q: Quadrant; title: Key; color: string }> = [
  { q: 'tout-de-suite', title: 'matrix.doNow', color: 'var(--ok)' },
  { q: 'gros-chantiers', title: 'matrix.bigProjects', color: 'var(--warn)' },
  { q: 'bonus', title: 'matrix.quickWins', color: 'var(--cyan)' },
  { q: 'a-oublier', title: 'matrix.drop', color: 'var(--muted)' },
]

export function Matrix({ projectId, ideas, selected, onSelect, onChanged }: Props) {
  const t = useT()
  const [pick, setPick] = useState<Record<number, { effort?: Effort; impact?: Impact }>>({})
  const [err, setErr] = useState<Failure | null>(null)

  async function set(i: Idea, patch: { effort?: Effort; impact?: Impact }) {
    const next = { effort: i.effort ?? undefined, impact: i.impact ?? undefined, ...pick[i.number], ...patch }
    setPick((p) => ({ ...p, [i.number]: next }))
    if (!next.effort || !next.impact) return
    setErr(null)
    try {
      await api.post(`/api/projects/${projectId}/issues/${i.number}/labels`, { effort: next.effort, impact: next.impact })
      onChanged()
    } catch (e) {
      setErr(fail(e))
    }
  }

  const todo = ideas.filter((i) => i.quadrant === 'a-classer')
  const chip = (i: Idea) => (
    <button key={i.number} className="side-item" style={selected === i.number ? { background: 'color-mix(in srgb, var(--c) 20%, transparent)' } : undefined} onClick={() => onSelect(i)}>
      <span className="truncate">{i.title}</span>
      <span className="muted text-xs">{i.effort}</span>
    </button>
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2" style={{ minHeight: 260 }}>
        {CELLS.map((c) => {
          const list = ideas.filter((i) => i.quadrant === c.q)
          return (
            <div key={c.q} className="rounded-lg border p-3" style={{ borderColor: 'var(--line)', borderTop: `3px solid ${c.color}`, background: 'var(--panel-2)' }}>
              <div className="mb-2 text-sm font-bold" style={{ color: c.color }}>
                {t(c.title)} <span className="muted text-xs">({list.length})</span>
              </div>
              <div className="flex flex-col">{list.map(chip)}</div>
              {list.length === 0 && <div className="muted text-xs">—</div>}
            </div>
          )
        })}
      </div>
      <div className="muted flex justify-between text-xs">
        <span>{t('matrix.effortLow')}</span>
        <span>{t('matrix.impactAxis')}</span>
        <span>{t('matrix.effortHigh')}</span>
      </div>
      <div className="rounded-lg border p-3" style={{ borderColor: 'var(--line)', borderStyle: 'dashed' }}>
        <div className="label">{t('matrix.toSort')} ({todo.length})</div>
        {todo.length === 0 && <div className="muted text-xs">{t('matrix.allSorted')}</div>}
        {todo.map((i) => (
          <div key={i.number} className="flex flex-wrap items-center gap-2 py-1">
            <button className="side-item" style={{ flex: 1, width: 'auto' }} onClick={() => onSelect(i)}>
              <span className="truncate">{i.title}</span>
            </button>
            <select aria-label={t('matrix.effortOf', { title: i.title })} value={pick[i.number]?.effort ?? i.effort ?? ''} onChange={(e) => void set(i, { effort: e.target.value as Effort })}>
              <option value="" disabled>{t('matrix.effort')}</option>
              <option value="S">S</option>
              <option value="M">M</option>
              <option value="L">L</option>
            </select>
            <select aria-label={t('matrix.impactOf', { title: i.title })} value={pick[i.number]?.impact ?? i.impact ?? ''} onChange={(e) => void set(i, { impact: e.target.value as Impact })}>
              <option value="" disabled>{t('matrix.impact')}</option>
              <option value="high">{t('matrix.high')}</option>
              <option value="medium">{t('matrix.medium')}</option>
              <option value="low">{t('matrix.low')}</option>
            </select>
          </div>
        ))}
        {err && <div className="err text-xs">{errorText(err.error, t)}</div>}
      </div>
    </div>
  )
}

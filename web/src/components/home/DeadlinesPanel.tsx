import type { HomeDeadline } from '../../../../shared/types'
import { useT } from '../../i18n/I18n'

function dayMonth(iso: string | null): string {
  if (!iso) return '—'
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(iso)
  return m ? `${m[2]}/${m[1]}` : '—'
}

export function DeadlinesPanel({ deadlines, onSelect }: { deadlines: HomeDeadline[]; onSelect: (id: string) => void }) {
  const t = useT()
  return (
    <section className="card home-panel">
      <div className="label">{t('home.deadlines')}</div>
      {deadlines.length === 0 && <div className="muted">{t('deadlines.none')}</div>}
      {deadlines.map((d) => (
        <button key={`${d.projectId}-${d.title}`} className="home-row" onClick={() => onSelect(d.projectId)}>
          <b>{dayMonth(d.dueOn)}</b>
          <span>
            {d.name} · {d.title} <span className="muted mono text-xs">({d.closed}/{d.total})</span>
          </span>
        </button>
      ))}
    </section>
  )
}

import type { HomeTodo } from '../../../../shared/types'
import { useT, type T } from '../../i18n/I18n'

function text(item: HomeTodo, t: T): string {
  // Le nombre est déjà affiché en tête de ligne : le texte ne le répète pas.
  if (item.kind === 'prs') return t('todo.prs', { count: item.count })
  if (item.kind === 'dirty') return t('todo.dirtyLabel', { count: item.count })
  return t('todo.journal')
}

export function TodoPanel({ todo, onSelect }: { todo: HomeTodo[]; onSelect: (id: string) => void }) {
  const t = useT()
  return (
    <section className="card home-panel">
      <div className="label">{t('home.todo')}</div>
      {todo.length === 0 && <div className="muted">{t('todo.none')}</div>}
      {todo.map((item) => (
        <button key={`${item.projectId}-${item.kind}`} className="home-row" onClick={() => onSelect(item.projectId)}>
          <b>{item.kind === 'journal' ? '!' : item.count}</b>
          <span>
            {text(item, t)} · {item.name}
          </span>
        </button>
      ))}
    </section>
  )
}

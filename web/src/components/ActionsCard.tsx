import { useEffect, useState } from 'react'
import type { CommitRef, ProjectDetail } from '../../../shared/types'
import { api } from '../api'
import type { ProjectWithGit } from './Sidebar'
import { useT } from '../i18n/I18n'
import { errorText, type Failure } from '../i18n/errorText'

/** Nombre maximal de commits renvoyés par l'API : s'ils sont tous non poussés, on affiche « 8+ ». */
const COMMITS_MAX = 8

interface Props {
  project: ProjectWithGit
  detail: ProjectDetail | null | undefined // undefined = chargement, null = pas de dépôt GitHub
  githubUrl: string | null
  /** Échec du chargement de `detail` (gh hors ligne, non connecté, limite atteinte) : affiché, plus d'attente. */
  error: Failure | null
}

/** Carte « À traiter » : PR ouvertes, commits non poussés, fichiers modifiés, bugs ouverts. */
export function ActionsCard({ project, detail, githubUrl, error }: Props) {
  const t = useT()
  const [commits, setCommits] = useState<CommitRef[] | null>(null)

  useEffect(() => {
    let alive = true
    api
      .get<CommitRef[]>(`/api/projects/${project.id}/commits`)
      .then((c) => alive && setCommits(c))
      .catch(() => alive && setCommits([]))
    return () => {
      alive = false
    }
  }, [project])

  const g = project.git
  const dirty = 'error' in g ? 0 : g.modified + g.untracked
  // `unpushed: null` partout = pas de remote (inconnu) : pas de ligne.
  const known = (commits ?? []).some((c) => c.unpushed !== null)
  const unpushedN = (commits ?? []).filter((c) => c.unpushed === true).length
  const unpushed = unpushedN === COMMITS_MAX ? `${COMMITS_MAX}+` : unpushedN
  const prs = detail?.prs ?? []
  const openPrs = detail?.openPrs ?? 0
  const bugs = detail?.openBugs ?? 0
  const showUnpushed = known && unpushedN > 0
  // Détail GitHub encore en chargement : on montre déjà les lignes git. En échec, il n'est plus attendu.
  const pending = commits === null || (detail === undefined && !error)
  const empty = openPrs === 0 && !showUnpushed && dirty === 0 && bugs === 0
  // Détail en échec : PR et bugs inconnus, donc jamais « Rien à traiter ».
  const nothing = !pending && !error && empty

  return (
    <section className="card">
      <div className="label">{t('actions.title')}</div>
      {pending && empty ? (
        <><div className="skeleton" /><div className="skeleton" style={{ width: '60%' }} /></>
      ) : nothing ? (
        <div className="muted text-sm">{t('actions.nothing')}</div>
      ) : (
        <div className="flex flex-col gap-2 text-sm">
          {openPrs > 0 && (
            <div>
              <div>{t('actions.prs', { count: openPrs })}</div>
              <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
                {prs.map((p) => (
                  <li key={p.number} className="truncate">
                    <a href={p.url} target="_blank" rel="noreferrer">#{p.number}</a> {p.title}
                    {p.isDraft && <span className="badge ml-2">{t('actions.draft')}</span>}
                  </li>
                ))}
                {openPrs > prs.length && githubUrl && (
                  <li>
                    <a className="text-xs" href={`${githubUrl}/pulls`} target="_blank" rel="noreferrer">{t('actions.morePrs', { count: openPrs - prs.length })}</a>
                  </li>
                )}
              </ul>
            </div>
          )}
          {showUnpushed && <div>{t('actions.unpushed', { count: unpushed })}</div>}
          {dirty > 0 && <div>{t('todo.dirty', { count: dirty })}</div>}
          {bugs > 0 && <div>{t('sprint.openBugs', { count: bugs })}</div>}
          {error && <div className="err text-xs">{errorText(error.error, t)}</div>}
        </div>
      )}
    </section>
  )
}

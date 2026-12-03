import { describe, expect, it } from 'vitest'
import { applyPrs, buildDeadlines, buildTodo, detailTargets, pickResume, toHomeProjects, type LocalWithGit } from '../server/domain/home.js'
import type { HomeProject, ProjectDetail, Tier } from '../shared/types.js'

const now = new Date('2026-12-02T12:00:00Z')

const p = (name: string, date: string | null, opts: { modified?: number; untracked?: number; repo?: boolean } = {}): LocalWithGit => ({
  id: name, name, path: `/x/${name}`, duplicates: [],
  repo: opts.repo === false ? null : { owner: 'o', name },
  git: { branch: 'main', modified: opts.modified ?? 0, untracked: opts.untracked ?? 0, ahead: 0, lastCommit: date ? { hash: 'h', date, subject: `s-${name}` } : null },
} as LocalWithGit)

const detail = (partial: Partial<ProjectDetail> = {}): ProjectDetail => ({ sprint: null, ideas: [], openBugs: 0, openPrs: 0, prs: [], journal: null, hasConvention: false, ...partial })

const hp = (name: string, tier: Tier, extra: Partial<HomeProject> = {}): HomeProject =>
  ({ id: name, name, tier, lastActivity: null, branch: null, dirty: 0, lastSubject: `s-${name}`, openPrs: 0, ...extra })

const sprint = (title: string, dueOn: string | null, open = 1, closed = 2) => ({ number: 1, title, dueOn, createdAt: '2026-01-01T00:00:00Z', open, closed, issues: [] })

describe('toHomeProjects', () => {
  it('trie par activité, null en dernier, et gère l’erreur git', () => {
    const err = { ...p('err', null), git: { error: 'boom' } } as LocalWithGit
    const res = toHomeProjects([p('old', '2025-01-01T00:00:00Z'), err, p('new', '2026-12-01T00:00:00Z', { modified: 2, untracked: 3 })], now)
    expect(res.map(x => x.name)).toEqual(['new', 'old', 'err'])
    expect(res[0].dirty).toBe(5)
    expect(res[2]).toMatchObject({ tier: 'veille', branch: null, dirty: 0, lastSubject: null, openPrs: 0 })
  })
})

describe('detailTargets', () => {
  it('prend au plus 8 projets actifs avec dépôt', () => {
    const projects = Array.from({ length: 10 }, (_, i) => p(`a${i}`, `2026-12-01T${String(10 + i).padStart(2, '0')}:00:00Z`))
    const home = toHomeProjects(projects, now)
    const ids = detailTargets(home, () => true)
    expect(ids).toHaveLength(8)
    expect(ids).toEqual(home.slice(0, 8).map(x => x.id))
  })
  it('repli sur le plus récent avec dépôt', () => {
    const home = toHomeProjects([p('a', '2020-01-01T00:00:00Z'), p('b', '2019-01-01T00:00:00Z'), p('c', '2018-01-01T00:00:00Z')], now)
    expect(detailTargets(home, id => id === 'b')).toEqual(['b'])
  })
  it('aucun dépôt : vide', () => {
    expect(detailTargets(toHomeProjects([p('a', '2026-12-01T00:00:00Z')], now), () => false)).toEqual([])
  })
})

describe('applyPrs', () => {
  // b : dépôt d'un autre propriétaire (absent de la carte) ; d : sans dépôt.
  const home = [hp('a', 'actif'), hp('b', 'actif'), hp('c', 'actif'), hp('d', 'actif')]
  const key = (id: string) => (id === 'd' ? null : `o/${id}`)
  it('prend la carte des dépôts du propriétaire, sinon 0 (jamais le détail)', () => {
    const res = applyPrs(home, key, new Map([['o/a', 1], ['o/c', 0]]))
    expect(res.map(x => x.openPrs)).toEqual([1, 0, 0, 0])
  })
  it('remotePrs null (liste en échec) : 0 partout, comme les badges absents', () => {
    expect(applyPrs(home, key, null).map(x => x.openPrs)).toEqual([0, 0, 0, 0])
  })
})

describe('pickResume', () => {
  it('saute les projets sans détail', () => {
    const last = { date: 'd', fait: 'F', reste: 'R', prochaine: 'P', url: 'u', createdAt: 'c' }
    const res = pickResume([hp('a', 'actif'), hp('b', 'actif')], new Map([['b', detail({ journal: { number: 1, url: 'u', sessions: [last, { ...last, fait: 'old' }] } })]]))
    expect(res).toEqual({ projectId: 'b', name: 'b', fait: 'F', prochaine: 'P', lastSubject: 's-b', hasJournal: true })
  })
  it('home vide : null', () => {
    expect(pickResume([], new Map())).toBeNull()
  })
  it('journal sans entrée : hasJournal false', () => {
    const res = pickResume([hp('a', 'actif')], new Map([['a', detail({ journal: { number: 1, url: 'u', sessions: [] } })]]))
    expect(res).toEqual({ projectId: 'a', name: 'a', fait: null, prochaine: null, lastSubject: 's-a', hasJournal: false })
  })
})

describe('buildDeadlines', () => {
  it('trie par échéance, null en dernier, exclut la veille', () => {
    const home = [hp('a', 'actif'), hp('b', 'actif'), hp('c', 'recent'), hp('d', 'veille')]
    const details = new Map([
      ['a', detail({ sprint: sprint('A', '2026-12-31') })],
      ['b', detail({ sprint: sprint('B', null) })],
      ['c', detail({ sprint: sprint('C', '2026-12-10', 1, 3) })],
      ['d', detail({ sprint: sprint('D', '2026-12-01') })],
    ])
    const res = buildDeadlines(home, details)
    expect(res.map(x => x.dueOn)).toEqual(['2026-12-10', '2026-12-31', null])
    expect(res[0]).toMatchObject({ closed: 3, total: 4 })
  })
})

describe('buildTodo', () => {
  it('ordonne prs, dirty, journal', () => {
    const home = [hp('a', 'actif', { dirty: 2 }), hp('b', 'recent', { openPrs: 3 }), hp('c', 'veille', { dirty: 1 }), hp('d', 'recent')]
    const details = new Map([['a', detail()], ['d', detail()]])
    const res = buildTodo(home, details)
    expect(res.map(t => `${t.kind}:${t.projectId}`)).toEqual(['prs:b', 'dirty:a', 'dirty:c', 'journal:a'])
  })
})

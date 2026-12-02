import { describe, expect, it } from 'vitest'
import { groupProjects, isVeilleOpen } from '../web/src/lib/groups.js'

const now = new Date('2026-12-02T12:00:00Z')
const git = (date: string) => ({ branch: 'main', modified: 0, untracked: 0, ahead: 0, lastCommit: { hash: 'abc', date, subject: 's' } })

describe('groupProjects', () => {
  it('regroupe par niveau en conservant l’ordre d’entrée', () => {
    const hier = { id: 'hier', git: git('2026-12-01T12:00:00Z') }
    const dix = { id: 'dix', git: git('2026-11-22T12:00:00Z') }
    const soixante = { id: 'soixante', git: git('2026-10-03T12:00:00Z') }
    const erreur = { id: 'erreur', git: { error: 'git KO' } }
    expect(groupProjects([erreur, soixante, dix, hier], now)).toEqual({ actif: [hier], recent: [dix], veille: [erreur, soixante] })
    expect(groupProjects([hier, dix, soixante, erreur], now).veille).toEqual([soixante, erreur])
  })
})

describe('isVeilleOpen', () => {
  const veille = [{ id: 'a' }, { id: 'b' }]
  it('reste replié par défaut', () => expect(isVeilleOpen(false, null, veille)).toBe(false))
  it('reste replié si la sélection est ailleurs', () => expect(isVeilleOpen(false, 'x', veille)).toBe(false))
  it('s’ouvre quand le projet sélectionné est en veille', () => expect(isVeilleOpen(false, 'b', veille)).toBe(true))
  it('respecte le dépliage manuel', () => expect(isVeilleOpen(true, null, veille)).toBe(true))
})

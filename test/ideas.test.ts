import { describe, expect, it } from 'vitest'
import { classifyIdea, groupMindMap } from '../shared/ideas.js'
import type { IssueRef } from '../shared/types.js'

const issue = (labels: string[], number = 1): IssueRef => ({ number, title: 't', url: 'u', state: 'OPEN', labels, milestone: null })

describe('classifyIdea', () => {
  it('fort + S = tout de suite', () => {
    const i = classifyIdea(issue(['idée', 'thème:jeux', 'effort:S', 'impact:fort']))
    expect(i).toMatchObject({ theme: 'jeux', quadrant: 'tout-de-suite', effort: 'S', impact: 'high' })
  })
  it('L + moyen = gros chantiers', () => {
    expect(classifyIdea(issue(['idée', 'effort:L', 'impact:moyen'])).quadrant).toBe('gros-chantiers')
  })
  it('S + faible = bonus', () => {
    expect(classifyIdea(issue(['idée', 'effort:S', 'impact:faible'])).quadrant).toBe('bonus')
  })
  it('M + faible = à oublier', () => {
    expect(classifyIdea(issue(['idée', 'effort:M', 'impact:faible'])).quadrant).toBe('a-oublier')
  })
  it('fort + M = gros chantiers, moyen + S = tout de suite, faible + L = à oublier', () => {
    expect(classifyIdea(issue(['effort:M', 'impact:fort'])).quadrant).toBe('gros-chantiers')
    expect(classifyIdea(issue(['effort:S', 'impact:moyen'])).quadrant).toBe('tout-de-suite')
    expect(classifyIdea(issue(['effort:L', 'impact:faible'])).quadrant).toBe('a-oublier')
  })
  it('impact sans effort ou effort sans impact = à classer', () => {
    expect(classifyIdea(issue(['impact:fort'])).quadrant).toBe('a-classer')
    expect(classifyIdea(issue(['effort:S'])).quadrant).toBe('a-classer')
  })
  it('préfixe de thème insensible à la casse', () => {
    expect(classifyIdea(issue(['Thème:UI'])).theme).toBe('UI')
    expect(classifyIdea(issue(['THEME:UI'])).theme).toBe('UI')
  })
  it('sans impact = à classer, sans thème = vide', () => {
    const i = classifyIdea(issue(['idée']))
    expect(i.quadrant).toBe('a-classer')
    expect(i.theme).toBe('')
  })
})

describe('groupMindMap', () => {
  it('trie par nombre décroissant, sans thème en dernier', () => {
    const ideas = [
      issue(['thème:a'], 1),
      issue(['x'], 2),
      issue(['x'], 3),
      issue(['x'], 4),
      issue(['thème:b'], 5),
      issue(['thème:b'], 6),
    ].map(classifyIdea)
    expect(groupMindMap(ideas).map((g) => [g.theme, g.ideas.length])).toEqual([['b', 2], ['a', 1], ['', 3]])
  })
})

describe('classifyIdea bilingue', () => {
  it('jeu anglais', () => {
    expect(classifyIdea(issue(['idea', 'theme:UI', 'effort:S', 'impact:high']))).toMatchObject({ theme: 'UI', impact: 'high', quadrant: 'tout-de-suite' })
  })
  it('jeu français', () => {
    expect(classifyIdea(issue(['idée', 'thème:Jeux', 'effort:L', 'impact:faible']))).toMatchObject({ theme: 'Jeux', impact: 'low', quadrant: 'a-oublier' })
  })
  it('sans thème : chaîne vide', () => {
    expect(classifyIdea(issue(['idea'])).theme).toBe('')
  })
  it("l'ancienne étiquette thème:Divers reste un thème nommé, distinct de sans thème", () => {
    expect(classifyIdea(issue(['thème:Divers'])).theme).toBe('Divers')
    const groups = groupMindMap([issue(['thème:Divers'], 1), issue(['x'], 2)].map(classifyIdea))
    expect(groups.map((g) => g.theme)).toEqual(['Divers', ''])
  })
})

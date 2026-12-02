import { describe, expect, it } from 'vitest'
import { LABEL_SETS, detectLabelSet, parseImpact } from '../shared/labels.js'

describe('detectLabelSet', () => {
  it('reconnaît le français', () => expect(detectLabelSet(['bug', 'idée'])).toBe('fr'))
  it('reconnaît l’anglais', () => expect(detectLabelSet(['idea', 'impact:high'])).toBe('en'))
  it('les deux jeux présents : le français gagne', () => expect(detectLabelSet(['idée', 'idea'])).toBe('fr'))
  it('labels communs seulement : null', () => expect(detectLabelSet(['bug', 'journal', 'effort:S'])).toBeNull())
  it('ignore la casse', () => expect(detectLabelSet(['Thème:UI'])).toBe('fr'))
  it('theme: anglais', () => expect(detectLabelSet(['Theme:UI'])).toBe('en'))
})

describe('parseImpact', () => {
  it('accepte les 6 valeurs', () => {
    expect(parseImpact('impact:fort')).toBe('high')
    expect(parseImpact('impact:moyen')).toBe('medium')
    expect(parseImpact('impact:faible')).toBe('low')
    expect(parseImpact('impact:high')).toBe('high')
    expect(parseImpact('impact:medium')).toBe('medium')
    expect(parseImpact('impact:low')).toBe('low')
  })
  it('refuse le reste', () => {
    expect(parseImpact('impact:x')).toBeNull()
    expect(parseImpact('effort:S')).toBeNull()
  })
})

describe('LABEL_SETS', () => {
  it('valeurs des deux jeux', () => {
    expect(LABEL_SETS.fr).toMatchObject({ idea: 'idée', themePrefix: 'thème:', journalTitle: '📓 Journal des sessions' })
    expect(LABEL_SETS.en).toMatchObject({ idea: 'idea', themePrefix: 'theme:', journalTitle: '📓 Session log' })
    expect(LABEL_SETS.fr.impact.high).toBe('impact:fort')
    expect(LABEL_SETS.en.impact.low).toBe('impact:low')
  })
})

import { describe, expect, it } from 'vitest'
import { journalTemplate, parseJournalComment } from '../server/domain/journal.js'

describe('parseJournalComment', () => {
  it('lit le format du journal', () => {
    const body = '## Session du 2026-12-01\n**Fait :** menu et scores\n**Reste :** tests\net doc\n**Prochaine étape :** publier\n**Issues touchées :** #12, #15'
    expect(parseJournalComment(body, 'u')).toEqual({ date: '2026-12-01', fait: 'menu et scores', reste: 'tests\net doc', prochaine: 'publier', url: 'u' })
  })
  it('texte libre : tout dans fait, sans exception', () => {
    expect(parseJournalComment('bossé sur le menu', 'u')).toEqual({ date: '', fait: 'bossé sur le menu', reste: '', prochaine: '', url: 'u' })
  })
  it('lit le format anglais', () => {
    const body = '## Session 2026-12-02\n**Done:** a\n**Left:** b\n**Next:** c\n**Issues:** #1'
    expect(parseJournalComment(body, 'u')).toEqual({ date: '2026-12-02', fait: 'a', reste: 'b', prochaine: 'c', url: 'u' })
  })
  it('journalTemplate décrit le format de la langue', () => {
    expect(journalTemplate('fr')).toContain('**Prochaine étape :**')
    expect(journalTemplate('en')).toContain('**Next:**')
  })
})

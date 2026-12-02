import { describe, expect, it } from 'vitest'
import { en } from '../web/src/i18n/en'
import { fr } from '../web/src/i18n/fr'
import { translate, type Dict } from '../web/src/i18n/translate'

const dicts = { en, fr } as Record<'en' | 'fr', Dict>

describe('dictionnaires', () => {
  it('en et fr ont les mêmes clés et la même forme', () => {
    const e = en as Dict
    const f = fr as Dict
    expect(Object.keys(f).sort()).toEqual(Object.keys(e).sort())
    for (const k of Object.keys(e)) expect(typeof f[k], k).toBe(typeof e[k])
  })
})

describe('translate', () => {
  it('pluriel français : 0 et 1 au singulier, 2 au pluriel', () => {
    expect(translate('fr', dicts, 'todo.dirty', { count: 0 })).toBe('0 fichier non commité')
    expect(translate('fr', dicts, 'todo.dirty', { count: 1 })).toBe('1 fichier non commité')
    expect(translate('fr', dicts, 'todo.dirty', { count: 2 })).toBe('2 fichiers non commités')
  })
  it('pluriel anglais : 1 au singulier, 0 et 2 au pluriel', () => {
    expect(translate('en', dicts, 'todo.dirty', { count: 1 })).toBe('1 uncommitted file')
    expect(translate('en', dicts, 'todo.dirty', { count: 0 })).toBe('0 uncommitted files')
    expect(translate('en', dicts, 'todo.dirty', { count: 2 })).toBe('2 uncommitted files')
  })
  it('todo.dirtyLabel : sans chiffre, bonne forme à 0, 1 et 2', () => {
    const want = { en: ['uncommitted files', 'uncommitted file', 'uncommitted files'], fr: ['fichier non commité', 'fichier non commité', 'fichiers non commités'] } as const
    for (const lang of ['en', 'fr'] as const)
      [0, 1, 2].forEach((count, i) => {
        const text = translate(lang, dicts, 'todo.dirtyLabel', { count })
        expect(text).not.toMatch(/\d/)
        expect(text).toBe(want[lang][i])
      })
  })
  it('repli sur l’anglais puis sur la clé', () => {
    const d = { en: { a: 'english', b: 'only en' }, fr: { a: 'français' } } as Record<'en' | 'fr', Dict>
    expect(translate('fr', d, 'a')).toBe('français')
    expect(translate('fr', d, 'b')).toBe('only en')
    expect(translate('fr', d, 'zzz')).toBe('zzz')
  })
  it('interpole {name} et laisse une variable manquante telle quelle', () => {
    const d = { en: { hi: 'Hello {name}, {who}' }, fr: {} } as Record<'en' | 'fr', Dict>
    expect(translate('en', d, 'hi', { name: 'Ada' })).toBe('Hello Ada, {who}')
  })
})

describe('correctifs de la revue finale', () => {
  it('project.modified / project.unpushed : accord en français à 0, 1 et 2', () => {
    expect([0, 1, 2].map((count) => translate('fr', dicts, 'project.modified', { count }))).toEqual(['0 modifié', '1 modifié', '2 modifiés'])
    expect([0, 1, 2].map((count) => translate('fr', dicts, 'project.unpushed', { count }))).toEqual(['0 non poussé', '1 non poussé', '2 non poussés'])
    expect([1, 2].map((count) => translate('en', dicts, 'project.modified', { count }))).toEqual(['1 modified', '2 modified'])
    expect([1, 2].map((count) => translate('en', dicts, 'project.unpushed', { count }))).toEqual(['1 unpushed', '2 unpushed'])
  })
  it('« sans thème » se distingue d’un vrai thème « Divers »', () => {
    expect(translate('fr', dicts, 'ideas.noTheme')).toBe('Sans thème')
  })
})

import { describe, expect, it } from 'vitest'
import { ago, duration } from '../web/src/lib/time'
import { en } from '../web/src/i18n/en'
import { fr } from '../web/src/i18n/fr'
import { translate, type Dict } from '../web/src/i18n/translate'
import type { Lang } from '../shared/types'

const now = new Date('2026-12-02T12:00:00Z')
const before = (ms: number) => new Date(now.getTime() - ms).toISOString()
const dicts = { en, fr } as Record<Lang, Dict>
const tIn = (lang: Lang) => (key: string, vars?: Record<string, string | number>) => translate(lang, dicts, key, vars)

describe('ago', () => {
  it('formate les durées en français', () => {
    const t = tIn('fr')
    expect(ago(before(30_000), now, t)).toBe("à l'instant")
    expect(ago(before(5 * 60_000), now, t)).toBe('il y a 5 min')
    expect(ago(before(2 * 3600_000), now, t)).toBe('il y a 2 h')
    expect(ago(before(30 * 3600_000), now, t)).toBe('hier')
    expect(ago(before(12 * 86400_000), now, t)).toBe('il y a 12 j')
  })
  it('formate les durées en anglais', () => {
    const t = tIn('en')
    expect(ago(before(30_000), now, t)).toBe('just now')
    expect(ago(before(5 * 60_000), now, t)).toBe('5 min ago')
    expect(ago(before(2 * 3600_000), now, t)).toBe('2 h ago')
    expect(ago(before(30 * 3600_000), now, t)).toBe('yesterday')
    expect(ago(before(12 * 86400_000), now, t)).toBe('12 d ago')
  })
  it('une date future donne « à l\'instant »', () => {
    expect(ago(before(-3600_000), now, tIn('fr'))).toBe("à l'instant")
  })
})

describe('duration', () => {
  it('formats how long something has lasted, in French', () => {
    const t = tIn('fr')
    expect(duration(before(30_000), now, t)).toBe("moins d'une minute")
    expect(duration(before(40 * 60_000), now, t)).toBe('40 min')
    expect(duration(before(2 * 3600_000), now, t)).toBe('2 h')
    expect(duration(before(30 * 3600_000), now, t)).toBe('1 j')
    expect(duration(before(3 * 86400_000), now, t)).toBe('3 j')
    expect(translate('fr', dicts, 'floor.since', { duration: duration(before(40 * 60_000), now, t) })).toBe('depuis 40 min')
  })
  it('formats how long something has lasted, in English', () => {
    const t = tIn('en')
    expect(duration(before(30_000), now, t)).toBe('less than a minute')
    expect(duration(before(40 * 60_000), now, t)).toBe('40 min')
    expect(duration(before(2 * 3600_000), now, t)).toBe('2 h')
    expect(duration(before(3 * 86400_000), now, t)).toBe('3 d')
    expect(translate('en', dicts, 'floor.since', { duration: duration(before(2 * 3600_000), now, t) })).toBe('for 2 h')
  })
  it('a future date counts as less than a minute', () => {
    expect(duration(before(-3600_000), now, tIn('en'))).toBe('less than a minute')
  })
})

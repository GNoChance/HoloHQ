import { describe, expect, it } from 'vitest'
import { DEFAULT_UI_PREFS, readUiPrefs, saveUiPrefs } from '../web/src/lib/uiPrefs'

const memory = () => {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data }
}
const broken = {
  getItem: (): string | null => {
    throw new Error('SecurityError')
  },
  setItem: (): void => {
    throw new Error('QuotaExceededError')
  },
}

describe('langue et apparence mises en cache pour le premier écran', () => {
  it('relit ce qui a été enregistré', () => {
    const s = memory()
    const prefs = { language: 'fr' as const, appearance: { theme: 'custom' as const, custom: { accent: '#112233', accent2: '#445566', mode: 'light' as const }, effects: 'subtle' as const } }
    saveUiPrefs(prefs, s)
    expect(readUiPrefs(s)).toEqual(prefs)
  })
  it('rien d’enregistré, JSON illisible ou valeurs inconnues : anglais et Holo', () => {
    expect(readUiPrefs(memory())).toEqual(DEFAULT_UI_PREFS)
    const s = memory()
    s.setItem('holohq.ui', '{oops')
    expect(readUiPrefs(s)).toEqual(DEFAULT_UI_PREFS)
    s.setItem('holohq.ui', JSON.stringify({ language: 'de', appearance: { theme: 'neon', effects: 'loud' } }))
    expect(readUiPrefs(s)).toEqual(DEFAULT_UI_PREFS)
    s.setItem('holohq.ui', JSON.stringify({ language: 'fr', appearance: { theme: 'day', effects: 'full', custom: 'x' } }))
    expect(readUiPrefs(s)).toEqual({ language: 'fr', appearance: { theme: 'day', effects: 'full' } })
  })
  it('stockage inaccessible (navigation privée) ou absent : aucun plantage', () => {
    expect(readUiPrefs(broken)).toEqual(DEFAULT_UI_PREFS)
    expect(() => saveUiPrefs(DEFAULT_UI_PREFS, broken)).not.toThrow()
    expect(readUiPrefs(undefined)).toEqual(DEFAULT_UI_PREFS)
    expect(() => saveUiPrefs(DEFAULT_UI_PREFS, undefined)).not.toThrow()
  })
})

describe('floor in ui prefs', () => {
  it('ui prefs keep a valid floor and drop an unknown one', () => {
    const s = memory()
    s.setItem('holohq.ui', JSON.stringify({ language: 'en', appearance: { theme: 'holo', effects: 'full', floor: 'openspace' } }))
    expect(readUiPrefs(s).appearance).toEqual({ theme: 'holo', effects: 'full', floor: 'openspace' })
    s.setItem('holohq.ui', JSON.stringify({ language: 'en', appearance: { theme: 'holo', effects: 'full', floor: 'loft' } }))
    expect(readUiPrefs(s).appearance).toEqual({ theme: 'holo', effects: 'full' })
  })
})

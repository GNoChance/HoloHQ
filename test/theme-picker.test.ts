import { describe, expect, it } from 'vitest'
import { customOf, selectFloor, selectTheme } from '../web/src/components/ThemePicker'
import { PRESETS, type Appearance } from '../shared/themes'

describe('selectTheme', () => {
  it('Perso → Mars → Perso garde les couleurs choisies (elles repartent avec la config)', () => {
    const custom = { accent: '#123456', accent2: '#abcdef', mode: 'light' as const }
    const mars = selectTheme({ theme: 'custom', custom, effects: 'subtle' }, 'mars')
    expect(mars).toEqual({ theme: 'mars', custom, effects: 'subtle' })
    expect(selectTheme(mars, 'custom')).toEqual({ theme: 'custom', custom, effects: 'subtle' })
  })
  it('premier passage en Perso : part des couleurs du thème affiché', () => {
    const a: Appearance = { theme: 'nebula', effects: 'full' }
    expect(selectTheme(a, 'custom')).toEqual({ theme: 'custom', effects: 'full', custom: { accent: PRESETS.nebula.accent, accent2: PRESETS.nebula.accent2, mode: 'dark' } })
    expect(customOf({ theme: 'day', effects: 'full' }).mode).toBe('light')
  })
  it('un préréglage sans Perso connu ne crée pas de couleurs Perso', () => {
    expect(selectTheme({ theme: 'holo', effects: 'full' }, 'terminal')).toEqual({ theme: 'terminal', effects: 'full' })
  })
})

describe('selectFloor', () => {
  it('sets appearance.floor and keeps the rest', () => {
    const a: Appearance = { theme: 'mars', effects: 'subtle' }
    expect(selectFloor(a, 'tower')).toEqual({ theme: 'mars', effects: 'subtle', floor: 'tower' })
  })
})

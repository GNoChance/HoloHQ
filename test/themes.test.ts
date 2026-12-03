import { describe, expect, it } from 'vitest'
import { contrast, ensureContrast, mix, parseHex, toHex } from '../shared/color'
import { COLD_FAR_MIN, COLD_FAR_OPACITY, DEFAULT_APPEARANCE, PRESETS, floorViewOf, customTheme, resolveTheme, themeVars, type Theme } from '../shared/themes'

function expectReadable(t: Theme) {
  expect(contrast(t.text, t.bg), `${t.id} text/bg`).toBeGreaterThanOrEqual(4.5)
  expect(contrast(t.text, t.panelA), `${t.id} text/panelA`).toBeGreaterThanOrEqual(4.5)
  expect(contrast(t.accent, t.bg), `${t.id} accent/bg`).toBeGreaterThanOrEqual(3)
}

describe('color', () => {
  it('parseHex : #rrggbb uniquement', () => {
    expect(parseHex('#4FD8FF')).toEqual([79, 216, 255])
    expect(parseHex('red')).toBeNull()
    expect(parseHex('#fff')).toBeNull()
    expect(parseHex('#4fd8ff55')).toBeNull()
  })
  it('toHex, mix et contrast', () => {
    expect(toHex([79, 216, 255])).toBe('#4fd8ff')
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5)
  })
  it('ensureContrast éclaircit ou assombrit jusqu’au seuil', () => {
    expect(contrast(ensureContrast('#111111', '#000000', 4.5), '#000000')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(ensureContrast('#eeeeee', '#ffffff', 4.5), '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(ensureContrast('#ffffff', '#000000', 4.5)).toBe('#ffffff')
  })
  it('ensureContrast : seuil inatteignable → noir ou blanc pur', () => {
    // Sur #777777, le noir (4.69) contraste plus que le blanc (4.48) ; 22:1 n'existe pas.
    expect(ensureContrast('#777777', '#777777', 22)).toBe('#000000')
    expect(ensureContrast('#202020', '#000000', 22)).toBe('#ffffff')
  })
  it('ensureContrast avec opacité : c’est la couleur vue sur le fond qui atteint le seuil', () => {
    const c = ensureContrast('#333333', '#000000', 3, 0.6)
    expect(contrast(mix('#000000', c, 0.6), '#000000')).toBeGreaterThanOrEqual(3)
  })
})

/** Seuils des étiquettes de projets ; `--node-cold` est aussi vu à 60 % d'opacité derrière le globe. */
function expectLabelFloors(t: Theme) {
  const v = themeVars(t, 'full')
  expect(contrast(v['--node'], t.bg), `${t.id} --node`).toBeGreaterThanOrEqual(4.5)
  expect(contrast(v['--node-sub'], t.bg), `${t.id} --node-sub`).toBeGreaterThanOrEqual(4.5)
  expect(contrast(v['--node-cold'], t.bg), `${t.id} --node-cold`).toBeGreaterThanOrEqual(3)
  expect(contrast(mix(t.bg, v['--node-cold'], COLD_FAR_OPACITY), t.bg), `${t.id} --node-cold far`).toBeGreaterThanOrEqual(COLD_FAR_MIN)
  expect(contrast(v['--node-cold-dot'], t.bg), `${t.id} --node-cold-dot`).toBeGreaterThanOrEqual(1.5)
}

describe('étiquettes des projets', () => {
  it('Holo garde exactement ses teintes', () => {
    const v = themeVars(PRESETS.holo, 'full')
    expect([v['--node'], v['--node-sub'], v['--node-cold'], v['--node-cold-dot'], v['--hi']]).toEqual(['#9fd6ea', '#6fa7bd', '#4d7486', '#2b5466', '#ffffff'])
  })
  it.each(Object.values(PRESETS).map((t) => [t.id, t] as const))('%s : planchers de contraste', (_id, t) => {
    expectLabelFloors(t)
  })
  it('le plancher derrière le globe est celui de Holo (aucun thème moins lisible)', () => {
    expect(COLD_FAR_OPACITY).toBe(0.6)
    const v = themeVars(PRESETS.holo, 'full')
    expect(contrast(mix(PRESETS.holo.bg, v['--node-cold'], COLD_FAR_OPACITY), PRESETS.holo.bg)).toBeGreaterThanOrEqual(COLD_FAR_MIN)
  })
})

describe('Perso : échantillon de couleurs', () => {
  const samples: [string, string][] = [
    ['#808080', '#808080'], ['#000000', '#ffffff'], ['#ffffff', '#000000'], ['#7f7f7f', '#3a3a3a'],
    ['#ff0000', '#00ff00'], ['#00ff00', '#0000ff'], ['#0000ff', '#ff0000'], ['#ffff00', '#ffff00'],
    ['#4fd8ff', '#4fd8ff'], ['#1f6feb', '#d97706'],
  ]
  const cases = samples.flatMap(([a, b]) => (['dark', 'light'] as const).map((m) => [a, b, m] as const))
  it.each(cases)('customTheme(%s, %s, %s) passe tous les seuils', (a, b, m) => {
    const t = customTheme(a, b, m)
    expectReadable(t)
    expect(contrast(t.accent2, t.bg), 'accent2/bg').toBeGreaterThanOrEqual(3)
    expect(contrast(t.muted, t.bg), 'muted/bg').toBeGreaterThanOrEqual(4.5)
    expect(contrast(t.title, t.bg), 'title/bg').toBeGreaterThanOrEqual(4.5)
    expectLabelFloors(t)
  })
})

describe('themes', () => {
  it('chaque préréglage est lisible (texte 4.5:1, accent 3:1)', () => {
    for (const t of Object.values(PRESETS)) expectReadable(t)
  })
  it('Holo reprend exactement la palette actuelle', () => {
    expect(PRESETS.holo).toMatchObject({ bg: '#020509', bg2: '#0c3247', accent: '#4fd8ff', accent2: '#ffb547', text: '#cfefff', title: '#eafaff', muted: '#7fb3c7', ok: '#4ade80', err: '#f87171', panelA: '#0b2a3a', panelB: '#04111a' })
    expect(PRESETS.day.mode).toBe('light')
    expect(PRESETS.day.glow).toBe(0.25)
  })
  it('Perso aux couleurs extrêmes reste lisible', () => {
    expectReadable(customTheme('#050505', '#ffb547', 'dark'))
    expectReadable(customTheme('#fafafa', '#222222', 'light'))
  })
  it('resolveTheme : Perso sans couleurs → Holo', () => {
    expect(resolveTheme({ theme: 'custom', effects: 'full' })).toBe(PRESETS.holo)
    expect(resolveTheme(DEFAULT_APPEARANCE)).toBe(PRESETS.holo)
    expect(resolveTheme({ theme: 'mars', effects: 'full' })).toBe(PRESETS.mars)
  })
  it('chaque préréglage garde un accent secondaire lisible (3:1 contre le fond)', () => {
    for (const t of Object.values(PRESETS)) expect(contrast(t.accent2, t.bg), `${t.id} accent2/bg`).toBeGreaterThanOrEqual(3)
  })
  it('themeVars : lueurs adoucies en effets discrets, accent en --c', () => {
    expect(themeVars(PRESETS.holo, 'full')['--glow']).toBe('1')
    expect(themeVars(PRESETS.holo, 'subtle')['--glow']).toBe('0.35')
    for (const t of Object.values(PRESETS)) {
      const full = Number(themeVars(t, 'full')['--glow'])
      const subtle = Number(themeVars(t, 'subtle')['--glow'])
      expect(subtle, t.id).toBeGreaterThan(0)
      expect(subtle, t.id).toBeLessThan(full)
    }
    expect(themeVars(PRESETS.holo, 'full')['--c']).toBe('#4fd8ff')
  })
})

describe('floorViewOf', () => {
  it('floorViewOf defaults to planets', () => {
    expect(floorViewOf({ theme: 'holo', effects: 'full' })).toBe('planets')
    expect(floorViewOf({ theme: 'holo', effects: 'full', floor: 'openspace' })).toBe('openspace')
  })
})

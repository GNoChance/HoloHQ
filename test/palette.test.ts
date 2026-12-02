import { describe, expect, it } from 'vitest'
import { categoryColors, globeColors } from '../web/src/theme/palette'
import { contrast } from '../shared/color'
import { customTheme, PRESETS, type Theme } from '../shared/themes'

const themes: Theme[] = [
  ...Object.values(PRESETS),
  customTheme('#050505', '#0a0a0a', 'dark'),
  customTheme('#fafafa', '#f5f5f5', 'light'),
  customTheme('#ff00ff', '#00ff00', 'light'),
]

describe('categoryColors (carte des idées)', () => {
  it('Holo garde exactement les couleurs d’avant les thèmes', () => {
    expect(categoryColors(PRESETS.holo)).toEqual(['#4fd8ff', '#ffb547', '#4ade80', '#a78bfa', '#f472b6', '#2dd4bf', '#a3e635'])
  })
  it('commence par les deux accents du thème', () => {
    for (const t of [PRESETS.mars, PRESETS.terminal, PRESETS.nebula]) expect(categoryColors(t).slice(0, 2), t.id).toEqual([t.accent, t.accent2])
  })
  it('au moins 5 couleurs, toutes lisibles (≥ 4.5:1) sur le fond des étiquettes', () => {
    for (const t of themes) {
      const colors = categoryColors(t)
      expect(colors.length, t.id).toBeGreaterThanOrEqual(5)
      for (const c of colors) expect(contrast(c, t.panelB), `${t.id} ${c}`).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('écarte les couleurs trop proches des accents (Nébuleuse : pas de second violet ni de second rose)', () => {
    const colors = categoryColors(PRESETS.nebula)
    expect(colors).not.toContain('#a78bfa')
    expect(colors).not.toContain('#f472b6')
  })
})

describe('globeColors', () => {
  it('Holo : couleurs d’avant les thèmes (cyan, ambre, veille #4d7486, cœur #0c3247)', () => {
    expect(globeColors(PRESETS.holo)).toEqual({ line: '#4fd8ff', hot: '#ffb547', cold: '#4d7486', core: '#0c3247' })
  })
  it('suit le thème : accent, accent secondaire, fond', () => {
    const g = globeColors(PRESETS.mars)
    expect(g.line).toBe(PRESETS.mars.accent)
    expect(g.hot).toBe(PRESETS.mars.accent2)
    expect(g.core).toBe(PRESETS.mars.bg2)
  })
})

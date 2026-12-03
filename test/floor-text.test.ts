import { describe, expect, it } from 'vitest'
import { textCols, wrapText } from '../web/src/lib/floorText'
import { bubbleWidth, tagWidth } from '../web/src/lib/floorFigures'

describe('text width', () => {
  it('ideographs and emoji take more room than a letter', () => {
    expect(textCols('abc')).toBe(3)
    expect(textCols('漢字')).toBeCloseTo(3.4)
    expect(textCols('👩‍👩‍👧')).toBeCloseTo(2.4)
    // Largeur réelle : 9 px par idéogramme, 8 px dans une étiquette (polices de repli : 1 em).
    expect(bubbleWidth('漢'.repeat(10))).toBeGreaterThanOrEqual(10 * 9 + 12)
    expect(tagWidth('漢'.repeat(10))).toBeGreaterThanOrEqual(10 * 8)
  })
})

describe('wrapText', () => {
  it('keeps a short text on one line', () => {
    expect(wrapText('npx vitest', 19)).toEqual(['npx vitest'])
  })
  it('breaks between words first, then inside a file name', () => {
    expect(wrapText('délègue : relire la branche', 19)).toEqual(['délègue : relire la', 'branche'])
    expect(wrapText('modifie floorLayout.ts', 19)).toEqual(['modifie', 'floorLayout.ts'])
    expect(wrapText('modifie final-review-report.md', 19)).toEqual(['modifie final-', 'review-report.md'])
  })
  it('never passes the width nor the number of lines; an ellipsis says that text is missing', () => {
    expect(wrapText('x'.repeat(60), 19)).toEqual(['x'.repeat(19), 'x'.repeat(18) + '…'])
    const texts = ['a '.repeat(40), 'supercalifragilisticexpialidocious and more words here', '漢字'.repeat(20), '👩‍👩‍👧'.repeat(12), 'édite src/components/floor/PlanetsView.tsx', '', ' ']
    for (const t of texts)
      for (const cols of [8, 19, 24]) {
        const lines = wrapText(t, cols)
        expect(lines.length).toBeLessThanOrEqual(2)
        for (const l of lines) expect(textCols(l), `${t} @${cols}`).toBeLessThanOrEqual(cols)
        const shown = lines.join('').replace(/\s/g, '')
        const all = t.replace(/\s/g, '')
        expect(shown === all || (shown.endsWith('…') && all.startsWith(shown.slice(0, -1))), `${t} @${cols}`).toBe(true)
      }
  })
})

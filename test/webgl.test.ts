import { afterEach, describe, expect, it, vi } from 'vitest'
import { hasWebGL, probeWebGL } from '../web/src/lib/webgl'

/** Faux `document` dont le canvas renvoie le contexte prévu pour chaque type. */
function stubCanvas(contexts: Record<string, unknown>) {
  const getContext = vi.fn((type: string) => contexts[type] ?? null)
  vi.stubGlobal('document', { createElement: () => ({ getContext }) })
  return getContext
}

afterEach(() => vi.unstubAllGlobals())

describe('probeWebGL', () => {
  it('vrai avec un contexte webgl2, sans essayer webgl', () => {
    const getContext = stubCanvas({ webgl2: {} })
    expect(probeWebGL()).toBe(true)
    expect(getContext).toHaveBeenCalledTimes(1)
  })

  it('retombe sur webgl quand webgl2 manque', () => {
    const getContext = stubCanvas({ webgl: {} })
    expect(probeWebGL()).toBe(true)
    expect(getContext.mock.calls.map((c) => c[0])).toEqual(['webgl2', 'webgl'])
  })

  it('faux sans aucun contexte', () => {
    stubCanvas({})
    expect(probeWebGL()).toBe(false)
  })

  it('faux si la création du contexte lève une exception', () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => { throw new Error('bloqué') } }) })
    expect(probeWebGL()).toBe(false)
  })

  it('libère le contexte de test', () => {
    const loseContext = vi.fn()
    stubCanvas({ webgl2: { getExtension: (n: string) => (n === 'WEBGL_lose_context' ? { loseContext } : null) } })
    probeWebGL()
    expect(loseContext).toHaveBeenCalledTimes(1)
  })
})

describe('hasWebGL', () => {
  it('ne sonde qu’une fois par chargement de page', () => {
    const getContext = stubCanvas({ webgl2: {} })
    expect(hasWebGL()).toBe(true)
    stubCanvas({})
    expect(hasWebGL()).toBe(true)
    expect(getContext).toHaveBeenCalledTimes(1)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { probeHoloHQ, startServer, type Probe, type StartDeps, type StartOptions } from '../server/start'

const opts: StartOptions = { demo: false, open: true, port: 4999, lang: null, dev: false }
function deps(state: Probe) {
  const d = { probe: vi.fn(async () => state), openUrl: vi.fn(), listen: vi.fn(async () => {}), log: vi.fn() }
  return d satisfies StartDeps
}

describe('startServer', () => {
  const savedPort = process.env.HOLOHQ_PORT
  afterEach(() => {
    if (savedPort === undefined) delete process.env.HOLOHQ_PORT
    else process.env.HOLOHQ_PORT = savedPort
  })

  it('instance HoloHQ déjà présente : réutilise et ouvre le navigateur', async () => {
    const d = deps('holohq')
    expect(await startServer(opts, d)).toEqual({ port: 4999, url: 'http://localhost:4999/', reused: true })
    expect(d.openUrl).toHaveBeenCalledWith('http://localhost:4999/')
    expect(d.listen).not.toHaveBeenCalled()
  })
  it('autre programme sur le port : rejette en citant le port et --port', async () => {
    const d = deps('other')
    await expect(startServer(opts, d)).rejects.toThrow(/4999.*--port/)
    expect(d.listen).not.toHaveBeenCalled()
  })
  it('port libre : lance le serveur puis ouvre le navigateur', async () => {
    const d = deps('free')
    expect((await startServer(opts, d)).reused).toBe(false)
    expect(d.listen).toHaveBeenCalledWith(opts, 4999)
    expect(d.openUrl).toHaveBeenCalledOnce()
  })
  it('open: false : aucun navigateur', async () => {
    const d = deps('holohq')
    await startServer({ ...opts, open: false }, d)
    const f = deps('free')
    await startServer({ ...opts, open: false }, f)
    expect(d.openUrl).not.toHaveBeenCalled()
    expect(f.openUrl).not.toHaveBeenCalled()
  })
  it('démo sans port : 4243, même si HOLOHQ_PORT est défini', async () => {
    const d = deps('free')
    process.env.HOLOHQ_PORT = '4777'
    expect((await startServer({ ...opts, demo: true, port: null }, d)).port).toBe(4243)
  })
  it('démo avec --port : --port gagne', async () => {
    const d = deps('free')
    process.env.HOLOHQ_PORT = '4777'
    expect((await startServer({ ...opts, demo: true, port: 5111 }, d)).port).toBe(5111)
  })
  it('démo demandée mais instance normale sur le port : rejette en citant le port et --port', async () => {
    const d = deps('holohq')
    await expect(startServer({ ...opts, demo: true }, d)).rejects.toThrow(/4999.*--port/)
    expect(d.listen).not.toHaveBeenCalled()
    expect(d.openUrl).not.toHaveBeenCalled()
  })
  it('instance normale demandée mais démo sur le port : rejette en citant le port et --port', async () => {
    const d = deps('holohq-demo')
    await expect(startServer(opts, d)).rejects.toThrow(/4999.*demo.*--port/)
    expect(d.listen).not.toHaveBeenCalled()
    expect(d.openUrl).not.toHaveBeenCalled()
  })
  it('démo déjà lancée sur le port : réutilisée', async () => {
    const d = deps('holohq-demo')
    expect((await startServer({ ...opts, demo: true }, d)).reused).toBe(true)
    expect(d.listen).not.toHaveBeenCalled()
  })
  it('hors démo : HOLOHQ_PORT sert quand --port est absent', async () => {
    const d = deps('free')
    process.env.HOLOHQ_PORT = '4777'
    expect((await startServer({ ...opts, port: null }, d)).port).toBe(4777)
  })
})

describe('probeHoloHQ', () => {
  afterEach(() => vi.unstubAllGlobals())
  const answer = (body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })))

  it('reconnaît HoloHQ et son mode', async () => {
    answer({ ok: true, app: 'holohq', demo: false })
    expect(await probeHoloHQ(4999)).toBe('holohq')
    answer({ ok: true, app: 'holohq', demo: true })
    expect(await probeHoloHQ(4999)).toBe('holohq-demo')
  })
  it('un autre programme qui répond { ok: true } n’est pas HoloHQ', async () => {
    answer({ ok: true })
    expect(await probeHoloHQ(4999)).toBe('other')
  })
  it('connexion refusée : libre', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    }))
    expect(await probeHoloHQ(4999)).toBe('free')
  })
})

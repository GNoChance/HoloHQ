import { describe, expect, it } from 'vitest'
import { finishWelcome } from '../web/src/lib/finishWelcome'

function fakePost(failOn: string[] = []) {
  const calls: string[] = []
  const post = async (path: string) => {
    calls.push(path)
    if (failOn.includes(path)) throw new Error(`boom ${path}`)
    return {}
  }
  return { post, calls }
}

describe('finishWelcome', () => {
  it('case décochée : aucun appel à /api/autostart', async () => {
    const f = fakePost()
    expect(await finishWelcome(f.post, {}, false)).toEqual({ saved: true })
    expect(f.calls).toEqual(['/api/config'])
  })
  it('case cochée : config puis autostart', async () => {
    const f = fakePost()
    expect(await finishWelcome(f.post, {}, true)).toEqual({ saved: true })
    expect(f.calls).toEqual(['/api/config', '/api/autostart'])
  })
  it('autostart en échec : saved vrai avec autostartError', async () => {
    const f = fakePost(['/api/autostart'])
    const r = await finishWelcome(f.post, {}, true)
    expect(r.saved).toBe(true)
    expect(r).toHaveProperty('autostartError')
  })
  it('config en échec : pas d\'autostart, saved faux', async () => {
    const f = fakePost(['/api/config'])
    const r = await finishWelcome(f.post, {}, true)
    expect(r).toMatchObject({ saved: false })
    expect(f.calls).toEqual(['/api/config'])
  })
})

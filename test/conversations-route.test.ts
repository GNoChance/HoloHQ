import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createApp, type Deps } from '../server/app.js'
import { NEW_SKILL_PROMPT } from '../server/claude/prompt.js'
import type { Run } from '../server/exec.js'
import type { ConversationsResult } from '../shared/types.js'
import { TEST_CONFIG as DEFAULTS, TEST_SETUP } from './helpers/config.js'

const root = await mkdtemp(join(tmpdir(), 'holohq-conv-'))
afterAll(() => rm(root, { recursive: true, force: true }))
await mkdir(join(root, 'p', '.git'), { recursive: true })

const KNOWN = '11111111-2222-4333-8444-555555555555'
const run: Run = async () => ({ stdout: '', stderr: '', code: 2 })
const host = { platform: 'win32' as NodeJS.Platform, env: {}, has: () => true }
const result: ConversationsResult = {
  readable: true,
  items: [{ id: KNOWN, title: 'Une conversation', updatedAt: '2026-12-01T10:00:00Z', branch: 'main', lastPrompt: null, active: false }],
}

function setup(extra: Partial<Deps> = {}, language: 'fr' | 'en' = 'en') {
  const spawned: Array<[string, string[]]> = []
  const deps: Deps = {
    setup: TEST_SETUP,
    config: { ...DEFAULTS, language, allowedOrigins: ['http://localhost:4242'], roots: [root], exclude: [] },
    run,
    now: () => new Date(),
    spawnDetached: (c, a) => void spawned.push([c, a]),
    launchHost: host,
    ...extra,
  }
  const app = createApp(deps)
  const h = { Host: 'localhost:4242' }
  const get = (p: string) => app.request(p, { headers: h })
  const post = (p: string, body?: unknown) =>
    app.request(p, { method: 'POST', headers: { ...h, Origin: 'http://localhost:4242', 'X-HoloHQ': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const id = async () => ((await (await get('/api/projects')).json()) as Array<{ id: string }>)[0].id
  return { app, spawned, get, post, id }
}

describe('GET /api/projects/:id/conversations', () => {
  it('returns the injected result', async () => {
    const s = setup({ conversations: async () => result })
    expect(await (await s.get(`/api/projects/${await s.id()}/conversations`)).json()).toEqual(result)
  })
  it('404 for unknown project', async () => {
    const s = setup({ conversations: async () => result })
    expect((await s.get('/api/projects/zzz/conversations')).status).toBe(404)
  })
  it('reader error gives { readable: false }', async () => {
    const s = setup({ conversations: async () => { throw new Error('boom') } })
    expect(await (await s.get(`/api/projects/${await s.id()}/conversations`)).json()).toEqual({ readable: false })
  })
  it('without a reader, an empty readable list', async () => {
    const s = setup()
    expect(await (await s.get(`/api/projects/${await s.id()}/conversations`)).json()).toEqual({ readable: true, items: [] })
  })
})

describe('POST /api/projects/:id/launch (nouveaux corps)', () => {
  it('resume known id spawns --resume', async () => {
    const s = setup({ conversations: async () => result })
    const res = await s.post(`/api/projects/${await s.id()}/launch`, { resume: KNOWN })
    expect(res.status).toBe(202)
    expect(s.spawned).toHaveLength(1)
    expect(s.spawned[0][1]).toContain('--resume')
    expect(s.spawned[0][1]).toContain(KNOWN)
  })
  it('resume unknown id gives 400 conversationUnknown', async () => {
    const s = setup({ conversations: async () => result })
    const res = await s.post(`/api/projects/${await s.id()}/launch`, { resume: '99999999-2222-4333-8444-555555555555' })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'conversationUnknown' })
    expect(s.spawned).toHaveLength(0)
  })
  it('resume with unreadable history gives 400 conversationUnknown', async () => {
    const s = setup({ conversations: async () => ({ readable: false }) })
    const res = await s.post(`/api/projects/${await s.id()}/launch`, { resume: KNOWN })
    expect(await res.json()).toMatchObject({ code: 'conversationUnknown' })
  })
  it('continue spawns --continue', async () => {
    const s = setup()
    expect((await s.post(`/api/projects/${await s.id()}/launch`, { continue: true })).status).toBe(202)
    expect(s.spawned[0][1]).toContain('--continue')
  })
  it('newSkill spawns prompt in config language', async () => {
    for (const lang of ['fr', 'en'] as const) {
      const s = setup({}, lang)
      expect((await s.post(`/api/projects/${await s.id()}/launch`, { newSkill: true })).status).toBe(202)
      expect(s.spawned[0][1]).toContain(NEW_SKILL_PROMPT[lang])
    }
  })
  it('two keys or none, or wrong shapes, gives 400 launchBodyInvalid', async () => {
    const s = setup({ conversations: async () => result })
    const id = await s.id()
    const bad: unknown[] = [{}, null, [], { continue: true, newSkill: true }, { skill: 'x', resume: KNOWN }, { continue: false }, { continue: 'true' }, { newSkill: 1 }, { prompt: 'x' }, { resume: 5 }, { skill: 'a', extra: 1 }]
    for (const body of bad) {
      const res = await s.post(`/api/projects/${id}/launch`, body)
      expect(res.status, JSON.stringify(body)).toBe(400)
      expect(await res.json(), JSON.stringify(body)).toMatchObject({ code: 'launchBodyInvalid' })
    }
    expect(s.spawned).toHaveLength(0)
  })
  it('skill path unchanged', async () => {
    const s = setup({ listSkills: async () => [{ name: 'avant-push', description: '', scope: 'project' } as never] })
    expect((await s.post(`/api/projects/${await s.id()}/launch`, { skill: 'avant-push' })).status).toBe(202)
    expect(s.spawned[0][1].join(' ')).toContain('/avant-push')
    expect(await (await s.post(`/api/projects/${await s.id()}/launch`, { skill: 'inconnue' })).json()).toMatchObject({ code: 'skillUnknown' })
  })
})

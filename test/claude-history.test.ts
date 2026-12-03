import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appendFile, mkdir, mkdtemp, rm, truncate, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  claudeProjectsRoot, createHistoryReader, encodeProjectDir, readRange, type ReadRange,
} from '../server/claude/history.js'

const NOW = new Date('2026-12-03T12:00:00.000Z')
const PROJECT = String.raw`C:\Users\ada\proj`
const CWD = String.raw`C:\Users\ada\proj`
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const user = (text: unknown, extra: Record<string, unknown> = {}) =>
  // Comme Claude Code : `message` vient avant `cwd` dans une ligne `user`.
  JSON.stringify({ type: 'user', message: { role: 'user', content: text }, cwd: CWD, gitBranch: 'main', ...extra })
const aiTitle = (t: string) => JSON.stringify({ type: 'ai-title', aiTitle: t, sessionId: 'x' })
const customTitle = (t: string) => JSON.stringify({ type: 'custom-title', customTitle: t })
const lastPrompt = (t?: string) => JSON.stringify(t === undefined ? { type: 'last-prompt' } : { type: 'last-prompt', lastPrompt: t })

let base: string
let root: string
let dir: string
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'holohq-hist-'))
  root = join(base, 'projects')
  dir = join(root, encodeProjectDir(PROJECT))
  await mkdir(dir, { recursive: true })
})
afterEach(() => rm(base, { recursive: true, force: true }))

/** Écrit une conversation `<id>.jsonl` datée de `ageS` secondes avant NOW. */
async function conv(n: number, lines: string[], ageS = 3600, where = dir) {
  const file = join(where, `${uid(n)}.jsonl`)
  await writeFile(file, lines.map(l => l + '\n').join(''))
  const t = new Date(NOW.getTime() - ageS * 1000)
  await utimes(file, t, t)
  return file
}
const reader = (over: Partial<Parameters<typeof createHistoryReader>[0]> = {}) =>
  createHistoryReader({ root, platform: 'win32', now: () => NOW, ...over })
async function items(over?: Parameters<typeof reader>[0]) {
  const r = await reader(over)(PROJECT)
  if (!r.readable) throw new Error('unreadable')
  return r.items
}
const spyRead = () => {
  const calls: Array<{ file: string; start: number; end: number }> = []
  const read: ReadRange = (file, start, end) => { calls.push({ file, start, end }); return readRange(file, start, end) }
  return { calls, read }
}

describe('claudeProjectsRoot', () => {
  it('uses CLAUDE_CONFIG_DIR, else ~/.claude/projects', () => {
    expect(claudeProjectsRoot({ CLAUDE_CONFIG_DIR: '/x' }, '/h')).toBe(join('/x', 'projects'))
    expect(claudeProjectsRoot({}, '/h')).toBe(join('/h', '.claude', 'projects'))
  })
})

describe('encodeProjectDir', () => {
  it('replaces every non-alphanumeric character with a dash', () => {
    expect(encodeProjectDir(PROJECT)).toBe('C--Users-ada-proj')
    expect(encodeProjectDir('/home/ada/My_Project')).toBe('-home-ada-My-Project')
  })
})

describe('createHistoryReader', () => {
  it('custom-title wins over ai-title', async () => {
    await conv(1, [user('salut'), aiTitle('Titre IA'), customTitle('Mon titre'), aiTitle('Autre IA')])
    expect((await items())[0].title).toBe('Mon titre')
  })

  it('uses ai-title when there is no custom-title', async () => {
    await conv(1, [user('salut'), aiTitle('Titre IA')])
    expect((await items())[0].title).toBe('Titre IA')
  })

  it('falls back to first typed prompt; no typed prompt excludes the file', async () => {
    await conv(1, [user('premiere demande\nsur deux lignes'), user('seconde')])
    await conv(2, [user([{ type: 'tool_result', content: 'x' }]), aiTitle('Sans demande')], 10)
    const r = await items()
    expect(r).toHaveLength(1)
    expect(r[0].title).toBe('premiere demande sur deux lignes')
  })

  it('last-prompt without lastPrompt falls back to last typed user text', async () => {
    await conv(1, [user('une'), lastPrompt('vieux'), user('deux'), lastPrompt()])
    expect((await items())[0].lastPrompt).toBe('vieux')
    await conv(2, [user('une'), user('derniere'), lastPrompt()], 10)
    expect((await items()).find(i => i.id === uid(2))?.lastPrompt).toBe('derniere')
  })

  it('ignores meta, tool_result and sidechain user lines', async () => {
    await conv(1, [
      user('reel'),
      user('meta', { isMeta: true }),
      user([{ type: 'tool_result', content: 'sortie' }]),
      user('sous-agent', { isSidechain: true }),
    ])
    await conv(2, [user('meta', { isMeta: true }), user([{ type: 'tool_result' }]), user('side', { isSidechain: true })], 10)
    const r = await items()
    expect(r.map(i => i.id)).toEqual([uid(1)])
    expect(r[0].title).toBe('reel')
    expect(r[0].lastPrompt).toBe('reel')
  })

  it('reads text parts of array content', async () => {
    await conv(1, [user([{ type: 'tool_result', content: 'x' }, { type: 'text', text: 'dans un tableau' }])])
    expect((await items())[0].lastPrompt).toBe('dans un tableau')
  })

  it('slash command shows as its name', async () => {
    await conv(1, [user('<command-name>/reprise</command-name><command-message>reprise</command-message><command-args></command-args>')])
    const [c] = await items()
    expect(c.lastPrompt).toBe('/reprise')
    expect(c.title).toBe('/reprise')
  })

  it('never surfaces other markup as text', async () => {
    await conv(1, [user('<local-command-stdout>sortie</local-command-stdout>'), user('vrai texte')])
    const [c] = await items()
    expect(c.title).toBe('vrai texte')
    expect(c.lastPrompt).toBe('vrai texte')
  })

  it('single line, truncated to 140', async () => {
    await conv(1, [user(`${'a'.repeat(100)}\n${'b'.repeat(100)}\n${'c'.repeat(100)}`)])
    const [c] = await items()
    for (const t of [c.title, c.lastPrompt]) {
      expect(t).not.toMatch(/\n/)
      expect(t!.length).toBeLessThanOrEqual(140)
    }
    expect(c.lastPrompt!.startsWith('a'.repeat(100) + ' b')).toBe(true)
  })

  it('takes the branch of the last message carrying one', async () => {
    await conv(1, [user('a', { gitBranch: 'old' }), user('b', { gitBranch: 'feat/x' }), user('c', { gitBranch: undefined })])
    expect((await items())[0].branch).toBe('feat/x')
  })

  it('skips other cwd and subfolders', async () => {
    await conv(1, [user('ici')])
    await conv(2, [user('ailleurs', { cwd: String.raw`C:\Users\ada\autre` })], 10)
    await mkdir(join(dir, uid(9)), { recursive: true })
    await conv(3, [user('sous-dossier')], 10, join(dir, uid(9)))
    expect((await items()).map(i => i.id)).toEqual([uid(1)])
  })

  it('win32: drive-letter case and separators ignored', async () => {
    await conv(1, [user('x', { cwd: 'c:/Users/ada/proj' })])
    expect(await items()).toHaveLength(1)
    expect(await items({ platform: 'linux' })).toHaveLength(0)
  })

  it('accents and apostrophe in path', async () => {
    const p = String.raw`C:\Users\ada\Soirée d'été`
    const d = join(root, encodeProjectDir(p))
    await mkdir(d, { recursive: true })
    await conv(1, [user('x', { cwd: p })], 60, d)
    const r = await reader()(p)
    expect(r.readable && r.items).toHaveLength(1)
  })

  it('finds the folder whatever the case of its name', async () => {
    const d = join(root, 'c--Users-ada-proj')
    await rm(dir, { recursive: true })
    await mkdir(d, { recursive: true })
    await conv(1, [user('x')], 60, d)
    expect(await items()).toHaveLength(1)
  })

  it('filters before counting: 5 kept, 30 scanned max', async () => {
    for (let i = 0; i < 7; i++) await conv(i + 1, [user(`bon ${i}`)], 1000 + i * 10)
    for (let i = 0; i < 3; i++) await conv(20 + i, [aiTitle('vide')], 10 + i)
    const r = await items()
    expect(r.map(i => i.id)).toEqual([1, 2, 3, 4, 5].map(uid))

    await rm(dir, { recursive: true })
    await mkdir(dir, { recursive: true })
    for (let i = 0; i < 40; i++) await conv(i + 1, [user('x', { cwd: String.raw`C:\autre` })], 100 + i)
    const { calls, read } = spyRead()
    expect(await items({ read })).toEqual([])
    expect(calls).toHaveLength(30)
  })

  it('rejected files read head only', async () => {
    await conv(1, [user('court', { cwd: String.raw`C:\autre` }), user('x'.repeat(200_000))])
    const { calls, read } = spyRead()
    expect(await items({ read })).toEqual([])
    expect(calls.length).toBeGreaterThan(0)
    for (const c of calls) expect(c.end - c.start).toBeLessThanOrEqual(65536)
  })

  it('first cwd line longer than 64 KiB: keeps reading until it is complete', async () => {
    await conv(1, [user('ancienne')], 600)
    await conv(2, [user(`collage ${'x'.repeat(200_000)}`), user('suite')], 300)
    const r = await items()
    expect(r.map(i => i.id)).toEqual([uid(2), uid(1)])
    expect(r[0].title!.startsWith('collage x')).toBe(true)
    expect(r[0].lastPrompt).toBe('suite')
  })

  it('first cwd line still being written: found once it is complete', async () => {
    const file = join(dir, `${uid(1)}.jsonl`)
    const line = user(`collage ${'x'.repeat(100_000)}`)
    await writeFile(file, line.slice(0, 80_000))
    const r = reader()
    const first = await r(PROJECT)
    expect(first.readable ? first.items : []).toEqual([])
    await appendFile(file, line.slice(80_000) + '\n' + user('suite') + '\n')
    const t = new Date(NOW.getTime() - 1000)
    await utimes(file, t, t)
    const res = await r(PROJECT)
    expect(res.readable && res.items.map(i => i.lastPrompt)).toEqual(['suite'])
  })

  it('rejected file with a first line over 64 KiB is not read past its first cwd line', async () => {
    const first = user('y'.repeat(200_000), { cwd: String.raw`C:\autre` })
    await conv(1, [first, user('x'.repeat(500_000)), user('z'.repeat(500_000))])
    const { calls, read } = spyRead()
    expect(await items({ read })).toEqual([])
    expect(calls.length).toBeGreaterThan(1)
    for (const c of calls) expect(c.end - c.start).toBeLessThanOrEqual(65536)
    expect(Math.max(...calls.map(c => c.end))).toBeLessThan(Buffer.byteLength(first) + 1 + 65536)
  })

  it('a first line that never ends is read 16 MiB at most, once', async () => {
    const file = join(dir, `${uid(1)}.jsonl`)
    await writeFile(file, '')
    await truncate(file, 20 * 1024 * 1024)
    let bytes = 0
    const read: ReadRange = async (_f, start, end) => { bytes += end - start; return Buffer.alloc(end - start, 0x78) }
    const r = reader({ read })
    expect(await r(PROJECT)).toEqual({ readable: false })
    expect(bytes).toBeGreaterThan(65536)
    expect(bytes).toBeLessThanOrEqual(16 * 1024 * 1024)
    bytes = 0
    await r(PROJECT)
    expect(bytes).toBe(0)
  })

  describe('concurrent calls on one reader', () => {
    const slow: ReadRange = async (file, start, end) => {
      await new Promise(r => setTimeout(r, 20))
      return readRange(file, start, end)
    }
    const touch = async (file: string, ageS: number) => {
      const t = new Date(NOW.getTime() - ageS * 1000)
      await utimes(file, t, t)
    }

    it('head path (first line over 64 KiB): an append after two concurrent calls is read like a fresh reader', async () => {
      const file = await conv(1, [user(`first ${'x'.repeat(100_000)}`), user('second')], 60)
      const r = reader({ read: slow })
      await Promise.all([r(PROJECT), r(PROJECT)])
      await appendFile(file, aiTitle('Real title') + '\n' + user('third') + '\n')
      await touch(file, 30)
      const next = await r(PROJECT)
      expect(next).toEqual(await reader()(PROJECT))
      expect(next.readable && next.items[0]).toMatchObject({ title: 'Real title', lastPrompt: 'third' })
    })

    it('tail path: an append after two concurrent calls is read like a fresh reader', async () => {
      const file = await conv(1, [user('first')], 90)
      const r = reader({ read: slow })
      await r(PROJECT)
      await appendFile(file, user('second') + '\n')
      await touch(file, 60)
      await Promise.all([r(PROJECT), r(PROJECT)])
      await appendFile(file, aiTitle('Real title') + '\n' + user('third') + '\n')
      await touch(file, 30)
      const next = await r(PROJECT)
      expect(next).toEqual(await reader()(PROJECT))
      expect(next.readable && next.items[0]).toMatchObject({ title: 'Real title', lastPrompt: 'third' })
    })
  })

  it('incremental: only appended bytes are read', async () => {
    const file = await conv(1, [user('debut'), aiTitle('T1')])
    const { calls, read } = spyRead()
    const r = reader({ read })
    await r(PROJECT)
    const size = (await import('node:fs')).statSync(file).size
    calls.length = 0
    await r(PROJECT)
    expect(calls).toHaveLength(0)

    const add = customTitle('T2') + '\n'
    await appendFile(file, add)
    const t = new Date(NOW.getTime() - 1000)
    await utimes(file, t, t)
    const res = await r(PROJECT)
    expect(calls).toEqual([{ file, start: size, end: size + Buffer.byteLength(add) }])
    expect(res.readable && res.items[0].title).toBe('T2')
  })

  it('partial last line is kept for next read', async () => {
    const file = join(dir, `${uid(1)}.jsonl`)
    await writeFile(file, user('debut') + '\n' + '{"type":"custom-title","customTitle":"Ti')
    const r = reader()
    const first = await r(PROJECT)
    expect(first.readable && first.items[0].title).toBe('debut')
    await appendFile(file, 'tre é"}\n')
    const t = new Date(NOW.getTime() - 1000)
    await utimes(file, t, t)
    const second = await r(PROJECT)
    expect(second.readable && second.items[0].title).toBe('Titre é')
  })

  it('shrunk file is re-read from 0', async () => {
    const file = await conv(1, [user('premier long texte pour grossir'), aiTitle('Ancien')])
    const { calls, read } = spyRead()
    const r = reader({ read })
    await r(PROJECT)
    await writeFile(file, user('neuf') + '\n')
    const t = new Date(NOW.getTime() - 1000)
    await utimes(file, t, t)
    calls.length = 0
    const res = await r(PROJECT)
    expect(calls[0].start).toBe(0)
    expect(res.readable && res.items[0].title).toBe('neuf')
    await truncate(file, Buffer.byteLength(user('neuf') + '\n') - 5)
    await utimes(file, new Date(NOW.getTime() - 500), new Date(NOW.getTime() - 500))
    calls.length = 0
    await r(PROJECT)
    expect(calls[0].start).toBe(0)
  })

  it('active within 120 s', async () => {
    await conv(1, [user('a')], 60)
    await conv(2, [user('b')], 180)
    const r = await items()
    expect(r.find(i => i.id === uid(1))).toMatchObject({ active: true, updatedAt: new Date(NOW.getTime() - 60_000).toISOString() })
    expect(r.find(i => i.id === uid(2))!.active).toBe(false)
  })

  it('missing root or dir → readable with no items', async () => {
    await rm(dir, { recursive: true })
    expect(await reader()(PROJECT)).toEqual({ readable: true, items: [] })
    expect(await reader({ root: join(base, 'nope') })(PROJECT)).toEqual({ readable: true, items: [] })
  })

  it('root that is not a directory → readable false', async () => {
    const f = join(base, 'file')
    await writeFile(f, 'x')
    expect(await reader({ root: f })(PROJECT)).toEqual({ readable: false })
  })

  it('unknown format → readable false', async () => {
    await conv(1, ['pas du json', '{"foo":1}'])
    await conv(2, ['<html>'], 10)
    expect(await reader()(PROJECT)).toEqual({ readable: false })
  })

  it('malformed lines are ignored', async () => {
    await conv(1, ['{cassé', user('ok')])
    expect((await items())[0].title).toBe('ok')
  })

  it('ids filtered by UUID', async () => {
    await conv(1, [user('ok')])
    await writeFile(join(dir, 'notes.jsonl'), user('notes') + '\n')
    expect((await items()).map(i => i.id)).toEqual([uid(1)])
  })

  it('keeps user text that merely looks like markup', async () => {
    for (const [n, text] of [[1, 'Array<string> vs string[]'], [2, 'pourquoi <Button> ne s affiche pas'], [3, 'si a<b and c>d alors'], [4, '<App />']] as const) {
      await conv(n, [user(text)], 10 * n)
    }
    const r = await items()
    expect(r.map(i => i.lastPrompt)).toEqual(['Array<string> vs string[]', 'pourquoi <Button> ne s affiche pas', 'si a<b and c>d alors', '<App />'])
  })

  it('strips known Claude Code markup blocks', async () => {
    await conv(1, [user('<system-reminder>bruit</system-reminder>vrai texte')])
    expect((await items())[0].lastPrompt).toBe('vrai texte')
  })

  it('colliding encoded dirs: each project gets its own conversations through one reader', async () => {
    const A = String.raw`C:\w\a b`
    const B = String.raw`C:\w\a-b`
    const d = join(root, encodeProjectDir(A))
    expect(encodeProjectDir(B)).toBe(encodeProjectDir(A))
    await mkdir(d, { recursive: true })
    await conv(1, [user('pour A', { cwd: A })], 60, d)
    await conv(2, [user('pour B', { cwd: B })], 30, d)
    for (const order of [[A, B], [B, A]]) {
      const r = reader()
      for (const p of order) {
        const res = await r(p)
        expect(res.readable && res.items.map(i => i.lastPrompt)).toEqual([p === A ? 'pour A' : 'pour B'])
      }
    }
  })

  it('a file read head-only for another project is completed when it matches', async () => {
    const A = String.raw`C:\w\a b`
    const B = String.raw`C:\w\a-b`
    const d = join(root, encodeProjectDir(A))
    await mkdir(d, { recursive: true })
    await conv(1, [user('debut B', { cwd: B }), user('x'.repeat(200_000)), user('fin B', { cwd: B })], 60, d)
    const r = reader()
    expect(await r(A)).toEqual({ readable: true, items: [] })
    const res = await r(B)
    expect(res.readable && res.items[0].lastPrompt).toBe('fin B')
  })
})

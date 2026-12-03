import { describe, expect, it } from 'vitest'
import { attribute, attributeAll, parseWorktrees, type Remembered } from '../server/floor/attribute.js'

const roots = [
  { projectId: 'a', path: '/w/a' },
  { projectId: 'a', path: '/w/a-2' },
  { projectId: 'b', path: '/w/a/wt' },
  { projectId: 'c', path: '/w/c' },
]

describe('attribute', () => {
  it('cwd inside a project', () => {
    const r = [{ projectId: 'p', path: '/w/p' }]
    expect(attribute({ cwd: '/w/p/src', paths: [] }, r, 'linux')).toBe('p')
    expect(attribute({ cwd: '/w/p', paths: [] }, r, 'linux')).toBe('p')
    expect(attribute({ cwd: '/w/p-2', paths: [] }, r, 'linux')).toBeNull()
  })
  it('longest root wins', () => {
    expect(attribute({ cwd: '/w/a/wt/x', paths: [] }, roots, 'linux')).toBe('b')
    expect(attribute({ cwd: '/w/a/src', paths: [] }, roots, 'linux')).toBe('a')
  })
  it('win32 case and separators', () => {
    const r = [{ projectId: 'p', path: 'D:\\work\\Proj' }]
    expect(attribute({ cwd: 'd:/work/Proj/src', paths: [] }, r, 'win32')).toBe('p')
    expect(attribute({ cwd: 'd:/work/Proj', paths: [] }, r, 'linux')).toBeNull()
  })
  it('votes from paths', () => {
    const paths = [['/w/c/1'], ['/w/a/2'], ['/w/a/3'], ['/w/a/4']]
    expect(attribute({ cwd: '/elsewhere', paths }, roots, 'linux')).toBe('a')
    expect(attribute({ cwd: null, paths: [['/w/c/1'], ['/w/a/2']] }, roots, 'linux')).toBe('c')
    expect(attribute({ cwd: '/elsewhere', paths: [['/nope']] }, roots, 'linux')).toBeNull()
    expect(attribute({ cwd: null, paths: [] }, roots, 'linux')).toBeNull()
  })
  it('a tool use votes once per project, however many paths it cites', () => {
    const paths = [['/w/c/1', '/w/c/2', '/w/c/3', '/nope'], ['/w/a/1'], ['/w/a/2', '/w/c/9']]
    // c : deux outils ; a : deux outils ; l'égalité va au plus récent.
    expect(attribute({ cwd: null, paths }, roots, 'linux')).toBe('c')
    expect(attribute({ cwd: null, paths: [...paths, ['/w/a/3']] }, roots, 'linux')).toBe('a')
  })
  it('Git Bash paths match Windows folders, on Windows only', () => {
    const r = [{ projectId: 'p', path: 'D:\\work\\proj' }]
    expect(attribute({ cwd: null, paths: [['/d/work/proj/a.ts']] }, r, 'win32')).toBe('p')
    expect(attribute({ cwd: '/d/work/proj', paths: [] }, r, 'win32')).toBe('p')
    expect(attribute({ cwd: null, paths: [['/d/work/proj/a.ts']] }, r, 'linux')).toBeNull()
  })
  it('parseWorktrees', () => {
    const out = 'worktree /w/a\nHEAD abc\nbranch refs/heads/main\n\nworktree /w/a-wt\nHEAD def\ndetached\n'
    expect(parseWorktrees(out)).toEqual(['/w/a', '/w/a-wt'])
    expect(parseWorktrees('')).toEqual([])
  })
})

describe('attributeAll', () => {
  const agent = (id: string, parentId: string | null, paths: string[][] = [], cwd: string | null = '/home') => ({ id, parentId, updatedAt: '2026-12-03T10:00:00Z', cwd, paths })
  const run = (agents: ReturnType<typeof agent>[], memory: Remembered = new Map()) => Object.fromEntries(attributeAll(agents, roots, 'linux', memory))

  it('a subagent without evidence takes the project of its session, in any order', () => {
    const list = [agent('c1', 's'), agent('s', null, [['/w/a/1']])]
    expect(run(list)).toEqual({ s: 'a', c1: 'a' })
    expect(run([...list].reverse())).toEqual({ s: 'a', c1: 'a' })
  })
  it('a session without evidence takes the majority project of its subagents', () => {
    const list = [agent('s', null), agent('c1', 's', [['/w/a/1']]), agent('c2', 's', [['/w/c/1']]), agent('c3', 's', [['/w/c/1']]), agent('c4', 's')]
    expect(run(list)).toEqual({ s: 'c', c1: 'a', c2: 'c', c3: 'c', c4: 'c' })
    expect(run([agent('s', null), agent('c1', 's')])).toEqual({ s: null, c1: null })
  })
  it('keeps the last project found while the agent stays on the floor', () => {
    const memory: Remembered = new Map()
    expect(run([agent('s', null, [['/w/a/1']])], memory)).toEqual({ s: 'a' })
    // Plus rien dans la fin du fichier : il reste là, même si ses sous-agents travaillent ailleurs.
    expect(run([agent('s', null), agent('c1', 's', [['/w/c/1']])], memory)).toEqual({ s: 'a', c1: 'c' })
    expect(run([agent('s', null), agent('c1', 's')], memory)).toEqual({ s: 'a', c1: 'c' })
    // Une nouvelle preuve remplace l'ancienne.
    expect(run([agent('s', null, [['/w/c/1']])], memory)).toEqual({ s: 'c' })
    // Parti de l'étage : oublié.
    run([], memory)
    expect(memory.size).toBe(0)
    expect(run([agent('s', null)], memory)).toEqual({ s: null })
  })
  it('a session placed by its subagents stays there once they are gone', () => {
    const memory: Remembered = new Map()
    run([agent('s', null), agent('c1', 's', [['/w/c/1']])], memory)
    expect(run([agent('s', null)], memory)).toEqual({ s: 'c' })
  })
})

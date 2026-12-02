import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')
const tsx = join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs')
const run = (env: Record<string, string>, ...args: string[]) =>
  spawnSync(process.execPath, [tsx, 'server/cli/config.ts', ...args], { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8' })

describe('CLI config', () => {
  const dir = mkdtempSync(join(tmpdir(), 'holohq-cli-'))
  const target = join(dir, 'config.json')
  const abs = (n: string) => join(dir, n)

  it('path affiche HOLOHQ_CONFIG', () => {
    expect(run({ HOLOHQ_CONFIG: target }, 'path').stdout.trim()).toBe(target)
  })

  it('import valide, fusionne avec les défauts et écrit le fichier', () => {
    const src = join(dir, 'in.json')
    writeFileSync(src, JSON.stringify({ projectsRoot: abs('p'), roots: [abs('p')], language: 'fr', owner: 'octocat' }))
    const r = run({ HOLOHQ_CONFIG: target }, 'import', src)
    expect(r.status).toBe(0)
    const cfg = JSON.parse(readFileSync(target, 'utf8'))
    expect(cfg).toMatchObject({ owner: 'octocat', language: 'fr', port: 4242, editorCommand: 'code' })
    expect(cfg.skills.resume).toBe('holohq:catch-up')
  })

  it('import refuse un fichier invalide, sans toucher à la config', () => {
    const before = readFileSync(target, 'utf8')
    const src = join(dir, 'bad.json')
    writeFileSync(src, JSON.stringify({ projectsRoot: 'relatif', roots: [], language: 'fr' }))
    const r = run({ HOLOHQ_CONFIG: target }, 'import', src)
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('projectsRoot')
    expect(readFileSync(target, 'utf8')).toBe(before)
  })

  it('un second import conserve l’ancien fichier en .bak', () => {
    const src = join(dir, 'in.json')
    expect(run({ HOLOHQ_CONFIG: target }, 'import', src).status).toBe(0)
    expect(existsSync(`${target}.bak`)).toBe(true)
  })
})

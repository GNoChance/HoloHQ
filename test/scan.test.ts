import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { projectId, scanLocalProjects } from '../server/projects/scan.js'
import type { Run } from '../server/exec.js'

let root: string
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'holohq-scan-')) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

const noRemote: Run = async () => ({ stdout: '', stderr: 'no remote', code: 2 })

describe('scanLocalProjects', () => {
  it('détecte les dépôts git, avec espaces et accents', async () => {
    await mkdir(join(root, 'a', '.git'), { recursive: true })
    await mkdir(join(root, 'b'), { recursive: true })
    await mkdir(join(root, 'c d é', '.git'), { recursive: true })
    const res = await scanLocalProjects([root], [], noRemote)
    expect(res.map((p) => p.name).sort()).toEqual(['a', 'c d é'])
    const p = res.find((x) => x.name === 'c d é')!
    expect(p.path).toBe(join(root, 'c d é'))
    expect(p.id).toBe(projectId(p.path))
    expect(p.id).toMatch(/^[0-9a-f]{10}$/)
    expect(p.repo).toBeNull()
  })

  it('ignore un .git à profondeur 2', async () => {
    await mkdir(join(root, 'x', 'y', '.git'), { recursive: true })
    expect(await scanLocalProjects([root], [], noRemote)).toEqual([])
  })

  it('accepte .git fichier (worktree) et respecte exclude', async () => {
    await mkdir(join(root, 'w'), { recursive: true })
    await writeFile(join(root, 'w', '.git'), 'gitdir: ../x')
    await mkdir(join(root, 'skip', '.git'), { recursive: true })
    const res = await scanLocalProjects([root], ['skip'], noRemote)
    expect(res.map((p) => p.name)).toEqual(['w'])
  })

  it('même dépôt cloné deux fois : une entrée, le plus récent gagne', async () => {
    await mkdir(join(root, 'HelloWorld', '.git'), { recursive: true })
    await mkdir(join(root, 'Hello World Copy', '.git'), { recursive: true })
    await utimes(join(root, 'HelloWorld', '.git'), new Date('2025-01-01'), new Date('2025-01-01'))
    await utimes(join(root, 'Hello World Copy', '.git'), new Date('2026-01-01'), new Date('2026-01-01'))
    const run: Run = async () => ({ stdout: 'https://github.com/octocat/hello-world.git\n', stderr: '', code: 0 })
    const res = await scanLocalProjects([root], [], run)
    expect(res).toHaveLength(1)
    expect(res[0].path).toBe(join(root, 'Hello World Copy'))
    expect(res[0].name).toBe('hello-world')
    expect(res[0].repo).toEqual({ owner: 'octocat', name: 'hello-world' })
    expect(res[0].duplicates).toEqual([join(root, 'HelloWorld')])
  })

  it('dédoublonne un même dossier présent dans deux racines imbriquées', async () => {
    await mkdir(join(root, 'p', '.git'), { recursive: true })
    const res = await scanLocalProjects([root, root], [], noRemote)
    expect(res).toHaveLength(1)
    expect(res[0].duplicates).toEqual([])
  })

  it('racine inexistante ignorée', async () => {
    expect(await scanLocalProjects([join(root, 'nope')], [], noRemote)).toEqual([])
  })
})

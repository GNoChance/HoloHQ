import { describe, it, expect } from 'vitest'
import { run } from '../server/exec'

describe('run', () => {
  it('capture stdout', async () => {
    expect(await run('node', ['-e', 'process.stdout.write("a b")'])).toMatchObject({ stdout: 'a b', code: 0 })
  })
  it('rend le code ≠ 0 sans exception', async () => {
    expect((await run('node', ['-e', 'process.exit(3)'])).code).toBe(3)
  })
  it('commande introuvable : ne rejette pas', async () => {
    expect((await run('commande-qui-nexiste-pas-qg', [])).code).not.toBe(0)
  })
  it('un argument avec espaces et guillemets arrive intact', async () => {
    const r = await run('node', ['-e', 'process.stdout.write(process.argv[1])', 'x y "z"'])
    expect(r.stdout).toBe('x y "z"')
  })
})

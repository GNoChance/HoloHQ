import { describe, expect, it } from 'vitest'
import { gitStatus } from '../server/git/status.js'
import type { Run } from '../server/exec.js'

const P = String.raw`C:\Users\ada\My Projects\Café`
const mk = (status: string, log: { stdout: string; code: number }): Run => async (cmd, args) => {
  expect(cmd).toBe('git')
  expect(args.slice(0, 2)).toEqual(['-C', P])
  if (args.includes('status')) return { stdout: status, stderr: '', code: 0 }
  return { stdout: log.stdout, stderr: '', code: log.code }
}
const okLog = { stdout: 'abc1234\x1f2026-11-30T10:00:00+01:00\x1ffeat: truc\n', code: 0 }

describe('gitStatus', () => {
  it('compte modifiés, non suivis, ahead', async () => {
    const s = await gitStatus(P, mk('## main...origin/main [ahead 2]\n M a.ts\n?? b.ts\n', okLog))
    expect(s).toEqual({
      branch: 'main', modified: 1, untracked: 1, ahead: 2,
      lastCommit: { hash: 'abc1234', date: '2026-11-30T10:00:00+01:00', subject: 'feat: truc' },
    })
  })
  it('à jour avec upstream : ahead 0', async () => {
    expect((await gitStatus(P, mk('## main...origin/main\n', okLog))).ahead).toBe(0)
  })
  it('sans upstream : ahead null', async () => {
    expect((await gitStatus(P, mk('## main\n', okLog))).ahead).toBeNull()
  })
  it('dépôt vide : lastCommit null', async () => {
    const s = await gitStatus(P, mk('## No commits yet on main\n?? x\n', { stdout: '', code: 128 }))
    expect(s.lastCommit).toBeNull()
    expect(s.branch).toBe('main')
    expect(s.untracked).toBe(1)
  })
  it('échec de git status : rejette', async () => {
    const run: Run = async () => ({ stdout: '', stderr: 'fatal', code: 128 })
    await expect(gitStatus(P, run)).rejects.toThrow()
  })
})

describe('gitStatus : dépôt vide avec upstream disparu', () => {
  it('extrait la branche', async () => {
    const s = await gitStatus(P, mk('## No commits yet on main...origin/main [gone]\n', { stdout: '', code: 128 }))
    expect(s.branch).toBe('main')
    expect(s.ahead).toBeNull()
  })
})

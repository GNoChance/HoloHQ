import type { GitStatus } from '../../shared/types.js'
import type { Run } from '../exec.js'

function parseHeader(line: string): { branch: string; ahead: number | null } {
  const h = line.replace(/^##\s*/, '')
  const empty = /^No commits yet on (.+)$/.exec(h)
  if (empty) return { branch: empty[1].split('...')[0], ahead: null }
  const m = /^(.+?)(?:\.\.\.(\S+))?(?: \[(.*)\])?$/.exec(h)
  if (!m) return { branch: h, ahead: null }
  const [, branch, upstream, info] = m
  if (!upstream) return { branch, ahead: null }
  if (info?.includes('gone')) return { branch, ahead: null }
  const a = /ahead (\d+)/.exec(info ?? '')
  return { branch, ahead: a ? Number(a[1]) : 0 }
}

export async function gitStatus(path: string, run: Run): Promise<GitStatus> {
  const [st, log] = await Promise.all([
    run('git', ['-C', path, 'status', '--porcelain=v1', '--branch']),
    run('git', ['-C', path, 'log', '-1', '--format=%h%x1f%cI%x1f%s']),
  ])
  if (st.code !== 0) throw new Error(st.stderr.trim() || 'git status failed')
  let branch = ''
  let ahead: number | null = null
  let modified = 0
  let untracked = 0
  for (const line of st.stdout.split(/\r?\n/)) {
    if (!line) continue
    if (line.startsWith('##')) ({ branch, ahead } = parseHeader(line))
    else if (line.startsWith('??')) untracked++
    else if (!line.startsWith('!!')) modified++
  }
  let lastCommit: GitStatus['lastCommit'] = null
  if (log.code === 0) {
    const [hash, date, subject] = log.stdout.replace(/\r?\n$/, '').split('\x1f')
    if (hash && date) lastCommit = { hash, date, subject: subject ?? '' }
  }
  return { branch, modified, untracked, ahead, lastCommit }
}

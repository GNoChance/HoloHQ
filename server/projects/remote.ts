import type { RepoRef } from '../../shared/types.js'

const PATTERNS = [
  /^https?:\/\/(?:[^@/]+@)?github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i,
  /^(?:ssh:\/\/)?git@github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i,
]

export function parseGithubRemote(url: string): RepoRef | null {
  const u = url.trim()
  for (const re of PATTERNS) {
    const m = re.exec(u)
    if (m) return { owner: m[1], name: m[2] }
  }
  return null
}

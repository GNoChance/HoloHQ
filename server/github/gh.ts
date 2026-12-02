import type { Run } from '../exec.js'

export class GhError extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message)
    this.name = 'GhError'
  }
}

/** Requête GraphQL via `gh` : le jeton ne quitte jamais gh. */
export async function ghGraphql<T>(run: Run, query: string, vars: Record<string, string | number>): Promise<T> {
  const args = ['api', 'graphql', '-f', `query=${query}`]
  for (const [k, v] of Object.entries(vars)) args.push(typeof v === 'number' ? '-F' : '-f', `${k}=${v}`)
  const r = await run('gh', args)
  if (r.code !== 0) throw new GhError(r.stderr.trim() || `gh failed (code ${r.code})`, r.code)
  const body = JSON.parse(r.stdout) as { data?: T; errors?: Array<{ message: string }> }
  if (body.errors?.length && !body.data) throw new GhError(body.errors.map((e) => e.message).join('; '), 0)
  return body.data as T
}

export async function ghJson<T>(run: Run, args: string[]): Promise<T> {
  const r = await run('gh', args)
  if (r.code !== 0) throw new GhError(r.stderr.trim() || `gh failed (code ${r.code})`, r.code)
  return JSON.parse(r.stdout) as T
}

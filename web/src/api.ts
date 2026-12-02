import type { ApiErrorBody, ErrorVars } from '../../shared/errors'

/** Erreur de l'API : `code` et `vars` (envoyés par le serveur) servent à la traduire, `message` est le texte anglais de repli. */
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public vars?: ErrorVars,
  ) {
    super(message)
  }
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, init)
  } catch {
    throw new ApiError('Server unreachable', 0, 'serverUnreachable')
  }
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    /* corps vide */
  }
  if (!res.ok) {
    const body = data && typeof data === 'object' ? (data as Partial<ApiErrorBody>) : {}
    const code = typeof body.code === 'string' ? body.code : undefined
    const msg = typeof body.error === 'string' && body.error ? body.error : undefined
    // Ni texte ni code (page d'erreur HTML d'un proxy, corps vide) : erreur interne, traduite avec le statut.
    if (!msg && !code) throw new ApiError(`Error ${res.status}`, res.status, 'internal', { detail: String(res.status) })
    const vars = body.vars && typeof body.vars === 'object' ? body.vars : undefined
    throw new ApiError(msg ?? `Error ${res.status}`, res.status, code, vars)
  }
  return data as T
}

export const api = {
  get: <T>(path: string): Promise<T> => request<T>(path, {}),
  post: <T>(path: string, body?: unknown): Promise<T> =>
    request<T>(path, {
      method: 'POST',
      headers: { 'X-HoloHQ': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    }),
}

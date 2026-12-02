// Cache GitHub mémoire (TTL en ms, horloge injectée).
const store = new Map<string, { at: number; value: Promise<unknown> }>()

export async function cached<T>(key: string, ttlMs: number, now: () => Date, load: () => Promise<T>): Promise<T> {
  const t = now().getTime()
  const hit = store.get(key)
  if (hit && t - hit.at < ttlMs) return hit.value as Promise<T>
  const value = load()
  store.set(key, { at: t, value })
  try {
    return await value
  } catch (e) {
    if (store.get(key)?.value === value) store.delete(key)
    throw e
  }
}

export function clearCaches(): void {
  store.clear()
}

export function forgetCached(key: string): void {
  store.delete(key)
}

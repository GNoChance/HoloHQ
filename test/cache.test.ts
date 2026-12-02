import { beforeEach, describe, expect, it } from 'vitest'
import { cached, clearCaches } from '../server/cache.js'

describe('cached', () => {
  beforeEach(() => clearCaches())
  it('TTL 60 s et clearCaches', async () => {
    let t = 0
    const now = () => new Date(t)
    let n = 0
    const load = async () => ++n
    await cached('k', 60_000, now, load)
    t = 59_000
    await cached('k', 60_000, now, load)
    expect(n).toBe(1)
    t = 61_000
    await cached('k', 60_000, now, load)
    expect(n).toBe(2)
    clearCaches()
    await cached('k', 60_000, now, load)
    expect(n).toBe(3)
  })
})

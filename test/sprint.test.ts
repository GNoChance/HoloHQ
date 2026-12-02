import { describe, expect, it } from 'vitest'
import { pickCurrentSprint } from '../server/domain/sprint.js'
import type { Milestone } from '../shared/types.js'

const m = (number: number, dueOn: string | null, createdAt = '2026-01-01T00:00:00Z'): Milestone => ({ number, title: `J${number}`, dueOn, createdAt, open: 1, closed: 0 })

describe('pickCurrentSprint', () => {
  it('prend l’échéance la plus proche', () => {
    expect(pickCurrentSprint([m(1, '2026-12-20T00:00:00Z'), m(2, '2026-12-10T00:00:00Z')])?.number).toBe(2)
  })
  it('préfère un jalon avec échéance', () => {
    expect(pickCurrentSprint([m(1, null), m(2, '2026-12-10T00:00:00Z')])?.number).toBe(2)
  })
  it('sans échéance : le plus récemment créé', () => {
    expect(pickCurrentSprint([m(1, null, '2026-01-01T00:00:00Z'), m(2, null, '2026-06-01T00:00:00Z')])?.number).toBe(2)
  })
  it('liste vide : null', () => {
    expect(pickCurrentSprint([])).toBeNull()
  })
})

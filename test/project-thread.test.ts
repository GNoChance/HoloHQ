import { describe, expect, it } from 'vitest'
import { activeTarget, afterFailedRead, shouldReread, withResumed } from '../web/src/components/ProjectThread'
import type { ClaudeConversation, ConversationsResult } from '../shared/types'

const NOW = Date.parse('2026-12-03T12:00:00.000Z')
const conv = (id: string, active: boolean): ClaudeConversation => ({ id, title: id, updatedAt: '2026-12-03T11:00:00.000Z', branch: null, lastPrompt: null, active })
const list = (...items: ClaudeConversation[]): ConversationsResult => ({ readable: true, items })

describe('withResumed', () => {
  it('a conversation resumed from the page counts as in progress for 2 minutes only', () => {
    const r = { a: NOW - 60_000, b: NOW - 3 * 60_000 }
    const seen = withResumed(list(conv('a', false), conv('b', false), conv('c', true)), r, NOW)
    expect(seen.readable && seen.items.map((c) => c.active)).toEqual([true, false, true])
    expect(withResumed({ readable: false }, r, NOW)).toEqual({ readable: false })
  })
})

describe('activeTarget (judged on a fresh read at click time)', () => {
  it('asks for confirmation when the fresh read says in progress, even if the page showed it free', () => {
    expect(activeTarget(list(conv('a', true)), conv('a', false), {}, NOW)).toMatchObject({ id: 'a', active: true })
  })
  it('launches when the fresh read says free and it was not resumed from here lately', () => {
    expect(activeTarget(list(conv('a', false)), conv('a', true), { a: NOW - 3 * 60_000 }, NOW)).toBeNull()
  })
  it('a resume from this page in the last 2 minutes still asks for confirmation', () => {
    expect(activeTarget(list(conv('a', false)), conv('a', false), { a: NOW - 30_000 }, NOW)).toMatchObject({ id: 'a', active: true })
  })
  it('missing from the fresh read or read failed: keeps the state shown on the page', () => {
    expect(activeTarget(list(conv('b', true)), conv('a', false), {}, NOW)).toBeNull()
    expect(activeTarget({ readable: false }, conv('a', true), {}, NOW)).toMatchObject({ id: 'a' })
    expect(activeTarget({ readable: false }, conv('a', false), {}, NOW)).toBeNull()
  })
})

describe('background re-reads', () => {
  it('skipped while one is in flight or if one started less than 1 s ago', () => {
    expect(shouldReread(0, NOW - 5_000, NOW)).toBe(true)
    expect(shouldReread(1, NOW - 5_000, NOW)).toBe(false)
    expect(shouldReread(0, NOW - 400, NOW)).toBe(false)
    expect(shouldReread(0, 0, NOW)).toBe(true)
  })
  it('a failed re-read keeps the last good result; only a first load falls back to unreadable', () => {
    const good = list(conv('a', false))
    expect(afterFailedRead(good)).toBe(good)
    expect(afterFailedRead(null)).toEqual({ readable: false })
  })
})

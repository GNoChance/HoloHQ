import { describe, expect, it } from 'vitest'
import { BIG_MS, KNOWN_ROLES, MAX_PER_ZONE, OUTSIDE, ROLE_TONES, actionText, buildScene, ellipsize, roleTone } from '../web/src/lib/floorScene'
import { en } from '../web/src/i18n/en'
import { fr } from '../web/src/i18n/fr'
import { translate, type Dict } from '../web/src/i18n/translate'
import { PRESETS, customTheme, themeVars } from '../shared/themes'
import type { AgentAction, AgentState, FloorAgent, FloorData, FloorProject } from '../shared/types'

const NOW = new Date('2026-12-03T12:00:00.000Z')
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const H = 3600_000

const project = (id: string, lastActivityMs: number | null, tier: FloorProject['tier'] = 'actif'): FloorProject => ({
  id, name: id.toUpperCase(), tier, lastActivity: lastActivityMs === null ? null : ago(lastActivityMs),
})
let seq = 0
const agent = (id: string, projectId: string | null, o: Partial<FloorAgent> = {}): FloorAgent => ({
  id, kind: 'session', parentId: null, projectId, state: 'working', title: `title ${id}`, role: null, model: 'opus',
  task: null, action: null, since: ago(60 * 60_000 - seq++ * 1000), updatedAt: ago(1000), ...o,
})
const sub = (id: string, parentId: string, projectId: string | null, o: Partial<FloorAgent> = {}): FloorAgent =>
  agent(id, projectId, { kind: 'subagent', parentId, title: null, role: 'reviewer', task: `task ${id}`, ...o })
const data = (projects: FloorProject[], agents: FloorAgent[], readable = true): FloorData => ({ generatedAt: NOW.toISOString(), readable, projects, agents })

describe('buildScene', () => {
  it('zones: big when agents or activity < 24 h', () => {
    const s = buildScene(data([project('recent', 2 * H), project('old', 3 * 24 * H), project('busy', 3 * 24 * H), project('never', null)], [agent('s1', 'busy')]), NOW)
    const big = Object.fromEntries(s.zones.map((z) => [z.id, z.big]))
    expect(big).toEqual({ busy: true, recent: true, old: false, never: false })
    expect(BIG_MS).toBe(24 * H)
  })

  it('outside zone only with agents', () => {
    const none = buildScene(data([project('p', 2 * H)], [agent('s1', 'p')]), NOW)
    expect(none.zones.map((z) => z.id)).toEqual(['p'])
    const s = buildScene(data([project('p', 2 * H)], [agent('s1', null)]), NOW)
    const out = s.zones.find((z) => z.id === OUTSIDE)!
    expect(out).toMatchObject({ name: null, big: true, tier: null, overflow: 0 })
    expect(out.agents.map((a) => a.id)).toEqual(['s1'])
  })

  it('agents of an unknown project land outside', () => {
    const s = buildScene(data([project('p', 2 * H)], [agent('s1', 'gone')]), NOW)
    expect(s.zones.find((z) => z.id === OUTSIDE)!.agents[0]).toMatchObject({ id: 's1', projectId: null })
  })

  it('order', () => {
    const projects = [project('small', 5 * 24 * H), project('quiet', H), project('one', 10 * H), project('three', 20 * H)]
    const agents = [agent('a', 'one'), agent('b', 'three'), agent('c', 'three'), agent('d', 'three'), agent('e', null), agent('f', null), agent('g', null), agent('h', null)]
    const s = buildScene(data(projects, agents), NOW)
    // outside has the most agents but stays last among the big zones
    expect(s.zones.map((z) => z.id)).toEqual(['three', 'one', 'quiet', OUTSIDE, 'small'])
  })

  it('ties on agent count go to the most recent activity', () => {
    const s = buildScene(data([project('older', 10 * H), project('newer', H), project('none', null)], []), NOW)
    expect(s.zones.map((z) => z.id)).toEqual(['newer', 'older', 'none'])
  })

  it('children follow their parent', () => {
    const s1 = agent('s1', 'p', { since: ago(50 * 60_000) })
    const s2 = agent('s2', 'p', { since: ago(40 * 60_000) })
    const b = sub('s1.b', 's1', 'p', { since: ago(5 * 60_000) })
    const a = sub('s1.a', 's1', 'p', { since: ago(10 * 60_000) })
    const s = buildScene(data([project('p', H)], [s2, b, s1, a]), NOW)
    expect(s.zones[0].agents.map((x) => x.id)).toEqual(['s1', 's1.a', 's1.b', 's2'])
  })

  it('a subagent whose session is elsewhere stays in its own project zone', () => {
    const s = buildScene(data([project('p', H), project('q', H)], [agent('s1', 'p'), sub('a1', 's1', 'q')]), NOW)
    expect(s.zones.find((z) => z.id === 'q')!.agents.map((x) => x.id)).toEqual(['a1'])
    expect(s.zones.find((z) => z.id === 'p')!.agents.map((x) => x.id)).toEqual(['s1'])
  })

  it('overflow keeps families whole', () => {
    const singles = [1, 2, 3, 4, 5].map((i) => agent(`s${i}`, 'p', { since: ago((60 - i) * 60_000) }))
    const fam = [agent('s6', 'p', { since: ago(30 * 60_000) }), sub('s6.a', 's6', 'p'), sub('s6.b', 's6', 'p')]
    const z = buildScene(data([project('p', H)], [...fam, ...singles]), NOW).zones[0]
    expect(MAX_PER_ZONE).toBe(6)
    expect(z.agents.map((x) => x.id)).toEqual(['s1', 's2', 's3', 's4', 's5'])
    expect(z.overflow).toBe(3)
  })

  it('a first family larger than the zone is trimmed rather than hidden', () => {
    const kids = [1, 2, 3, 4, 5, 6, 7].map((i) => sub(`a${i}`, 's1', 'p', { since: ago((20 - i) * 60_000) }))
    const z = buildScene(data([project('p', H)], [agent('s1', 'p'), ...kids]), NOW).zones[0]
    expect(z.agents.map((x) => x.id)).toEqual(['s1', 'a1', 'a2', 'a3', 'a4', 'a5'])
    expect(z.overflow).toBe(2)
  })

  it('who is shown does not depend on state changes: 1 session and 7 subagents that keep writing', () => {
    const at = (writes: number[]) => [agent('s', 'p'), ...writes.map((w, i) => sub(`c${i}`, 's', 'p', { since: ago(w * 1000) }))]
    const shown = (writes: number[]) => buildScene(data([project('p', H)], at(writes)), NOW).zones[0].agents.map((a) => a.id)
    expect(shown([1, 2, 3, 4, 5, 6, 7])).toEqual(shown([7, 6, 5, 4, 3, 2, 1]))
  })

  it('an arrival never hides an agent already shown', () => {
    const p = [project('p', H)]
    const one = [agent('m', 'p'), sub('m.1', 'm', 'p'), sub('m.2', 'm', 'p'), agent('n', 'p'), sub('n.1', 'n', 'p'), sub('n.2', 'n', 'p')]
    const before = buildScene(data(p, one), NOW).zones[0].agents.map((a) => a.id)
    expect(before).toHaveLength(6)
    // Arrivent : une session et un sous-agent qui passeraient devant les autres dans l'ordre.
    const two = [agent('a', 'p'), sub('m.0', 'm', 'p'), ...one]
    const z = buildScene(data(p, two), NOW, new Set(before)).zones[0]
    expect(z.agents.map((a) => a.id)).toEqual(before)
    expect(z.overflow).toBe(2)
    // Une place se libère : un nouveau la prend, les autres restent.
    const after = buildScene(data(p, two.filter((a) => a.id !== 'n.2')), NOW, new Set(before)).zones[0].agents.map((a) => a.id)
    expect(after).toHaveLength(6)
    expect(before.filter((id) => id !== 'n.2').every((id) => after.includes(id))).toBe(true)
  })

  it('labels: title for a session, task for a subagent', () => {
    const z = buildScene(data([project('p', H)], [agent('s1', 'p', { title: 'Session title' }), sub('a1', 's1', 'p', { task: 'Sub task' })]), NOW).zones[0]
    expect(z.agents.map((a) => a.label)).toEqual(['Session title', 'Sub task'])
    expect(z).toMatchObject({ name: 'P', tier: 'actif' })
  })

  it('counts', () => {
    const states: AgentState[] = ['working', 'working', 'waiting', 'resting', 'resting', 'resting']
    const agents = states.map((state, i) => agent(`s${i}`, i % 2 ? null : 'p', { state }))
    // counts include agents cut by the overflow
    const many = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => agent(`m${i}`, 'q', { state: 'waiting' }))
    expect(buildScene(data([project('p', H), project('q', H)], [...agents, ...many]), NOW).counts).toEqual({ working: 2, waiting: 9, resting: 3 })
    expect(buildScene(data([], [], false), NOW).counts).toEqual({ working: 0, waiting: 0, resting: 0 })
  })
})

describe('roleTone', () => {
  it('roleTone is stable', () => {
    expect(roleTone('code-reviewer')).toBe(roleTone('code-reviewer'))
    for (const r of ['general-purpose', 'code-reviewer', 'Explore', 'Plan', 'a', '']) {
      const v = roleTone(r)
      expect(Number.isInteger(v) && v >= 0 && v <= 5).toBe(true)
    }
    expect(roleTone(null)).toBe(0)
    expect(ROLE_TONES).toHaveLength(6)
  })
  it('the six role tones are distinct colours in every theme', () => {
    const themes = [...Object.values(PRESETS), customTheme('#3366ff', '#ff9900', 'dark'), customTheme('#3366ff', '#ff9900', 'light'), customTheme('#22cc88', '#cc2288', 'dark')]
    for (const th of themes)
      for (const effects of ['full', 'subtle'] as const) {
        const vars = themeVars(th, effects)
        const values = ROLE_TONES.map((v) => vars[v]?.toLowerCase())
        expect(values.every(Boolean), th.id).toBe(true)
        expect(new Set(values).size, th.id + ': ' + values.join(' ')).toBe(6)
      }
  })
})

describe('built-in roles', () => {
  const tone = (r: string) => roleTone(r)
  it('have tones of their own, never the tone of a session', () => {
    const tones = KNOWN_ROLES.map(tone)
    expect(tones).not.toContain(roleTone(null))
    // Six rôles pour cinq teintes : seuls les deux plus rares en partagent une.
    expect(new Set(tones).size).toBe(5)
    expect(new Set(tones.slice(0, 5)).size).toBe(5)
    for (const r of ['a', 'designer', 'security-auditor', 'x1', 'x2', 'x3']) expect(tone(r)).not.toBe(roleTone(null))
  })
  it('a plugin role has the tone of its short name', () => {
    expect(tone('some-plugin:code-reviewer')).toBe(tone('code-reviewer'))
    expect(tone('Explore')).toBe(tone('explore'))
  })
})

describe('ellipsize', () => {
  it('counts columns, not characters: wide text is cut earlier', () => {
    expect(ellipsize('abcdef', 6)).toBe('abcdef')
    expect(ellipsize('abcdefg', 6)).toBe('abcde…')
    expect(ellipsize('漢字漢字漢字', 6)).toBe('漢字…')
    // Jamais au milieu d'un emoji composé.
    expect(ellipsize('👩‍👩‍👧 family day', 6)).toBe('👩‍👩‍👧 f…')
  })
})

describe('floor.counts', () => {
  const dicts = { en, fr } as Record<'en' | 'fr', Dict>
  const counts = (lang: 'en' | 'fr', waiting: number) => translate(lang, dicts, 'floor.counts', { working: 3, waiting, resting: 1, count: waiting })
  it('agrees with the number of waiting agents', () => {
    expect([0, 1, 2].map((n) => counts('fr', n).split(' · ')[1])).toEqual(['0 attend ta réponse', '1 attend ta réponse', '2 attendent ta réponse'])
    expect([1, 2].map((n) => counts('en', n))).toEqual(['3 working · 1 waiting for you · 1 resting', '3 working · 2 waiting for you · 1 resting'])
  })
})

describe('actionText', () => {
  const t = (key: string, vars?: Record<string, string | number>) => `${key}${vars ? JSON.stringify(vars) : ''}`
  const act = (verb: AgentAction['verb'], target: string | null): AgentAction => ({ verb, target })
  it('translates the verb with its target', () => {
    expect(actionText(act('edit', 'a.ts'), t)).toBe('floor.verb.edit{"target":"a.ts"}')
    expect(actionText(act('run', 'npm test'), t)).toBe('floor.verb.run{"target":"npm test"}')
  })
  it('run without a target says it runs a command', () => {
    expect(actionText(act('run', null), t)).toBe('floor.verb.runNone')
  })
})

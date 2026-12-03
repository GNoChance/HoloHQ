import { describe, expect, it } from 'vitest'
import { KNOWN_ROLES, modelName, roleName, tagText, type SceneAgent } from '../web/src/lib/floorScene'
import { MODEL_MAX, ROLE_MAX, TAG_MAX } from '../web/src/lib/floorFigures'
import { en } from '../web/src/i18n/en'
import { fr } from '../web/src/i18n/fr'
import { translate, type Dict } from '../web/src/i18n/translate'
import type { T } from '../web/src/i18n/I18n'

const dicts = { en: en as Dict, fr: fr as Dict }
const tEn: T = (key, vars) => translate('en', dicts, key, vars)
const tFr: T = (key, vars) => translate('fr', dicts, key, vars)

describe('roleName', () => {
  it('known roles get a short translated name', () => {
    const fr = ['general-purpose', 'code-reviewer', 'Explore', 'Plan', 'claude-code-guide', 'web-fetch'].map((r) => roleName(r, tFr))
    expect(fr).toEqual(['agent', 'relecture', 'exploration', 'plan', 'guide', 'web'])
    const en = ['general-purpose', 'code-reviewer', 'Explore', 'Plan', 'claude-code-guide', 'web-fetch'].map((r) => roleName(r, tEn))
    expect(en).toEqual(['agent', 'review', 'explore', 'plan', 'guide', 'web'])
    for (const id of KNOWN_ROLES) for (const t of [tEn, tFr]) expect(Array.from(roleName(id, t)).length).toBeLessThanOrEqual(ROLE_MAX)
  })

  it('an unknown role stays whole if it fits, else its first word-part, never cut mid-word', () => {
    expect(roleName('designer', tFr)).toBe('designer')
    expect(roleName('security-auditor-deluxe', tFr)).toBe('security')
    expect(roleName('data_pipeline_builder', tFr)).toBe('data')
    expect(roleName('release manager bot', tFr)).toBe('release')
  })

  it('a role from a plugin goes by its short name', () => {
    expect(roleName('some-plugin:code-reviewer', tFr)).toBe('relecture')
    expect(roleName('some-plugin:designer', tFr)).toBe('designer')
  })

  it('a first word-part too long is the only case that gets an ellipsis', () => {
    expect(roleName('supercalifragilistic-helper', tFr)).toBe('supercalifr…')
  })
})

describe('modelName', () => {
  it('keeps the family of a Claude model, a short name as is, else the first word-part', () => {
    expect(modelName('sonnet')).toBe('sonnet')
    expect(modelName('claude-opus-4-5-20251101')).toBe('opus')
    expect(modelName('inherit')).toBe('inherit')
    expect(modelName('custom-local-model')).toBe('custom')
    expect(Array.from(modelName('x'.repeat(20))).length).toBeLessThanOrEqual(MODEL_MAX)
  })
})

describe('tagText', () => {
  const sub = (role: string | null, model: string | null): SceneAgent => ({
    id: 'c', kind: 'subagent', parentId: 's', state: 'working', label: null, role, model, task: null, action: null, since: '', projectId: null,
  })
  it('« role · model », either part alone, never longer than TAG_MAX', () => {
    expect(tagText(sub('general-purpose', 'sonnet'), tFr)).toBe('agent · sonnet')
    expect(tagText(sub('code-reviewer', 'opus'), tFr)).toBe('relecture · opus')
    expect(tagText(sub('code-reviewer', null), tEn)).toBe('review')
    expect(tagText(sub(null, 'haiku'), tEn)).toBe('haiku')
    expect(tagText(sub(null, null), tEn)).toBe('')
    expect(Array.from(tagText(sub('a-very-long-role-name-indeed', 'x'.repeat(30)), tEn)).length).toBeLessThanOrEqual(TAG_MAX)
  })
})

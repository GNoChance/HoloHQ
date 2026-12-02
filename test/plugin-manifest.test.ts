import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SKILL_NAME } from '../server/skills'

const root = join(import.meta.dirname, '..')
const readJson = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'))

describe('plugin holohq', () => {
  it('marketplace.json pointe vers le plugin holohq', () => {
    const m = readJson('.claude-plugin/marketplace.json')
    expect(m.plugins[0].name).toBe('holohq')
    expect(existsSync(join(root, m.plugins[0].source, '.claude-plugin/plugin.json'))).toBe(true)
  })

  it('plugin.json se nomme holohq', () => {
    expect(readJson('plugin/.claude-plugin/plugin.json').name).toBe('holohq')
  })

  it('les skills sont catch-up, kickoff et wrap-up, bien formées', () => {
    const dir = join(root, 'plugin/skills')
    const names = readdirSync(dir).sort()
    expect(names).toEqual(['catch-up', 'kickoff', 'wrap-up'])
    for (const n of names) {
      const text = readFileSync(join(dir, n, 'SKILL.md'), 'utf8')
      const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ''
      const name = /^name:\s*(.+)$/m.exec(fm)?.[1].trim()
      const description = /^description:\s*(.+)$/m.exec(fm)?.[1].trim().replace(/^["']/, '')
      expect(name, n).toBe(n)
      expect(SKILL_NAME.test(name ?? ''), n).toBe(true)
      expect(description?.startsWith('Use when'), n).toBe(true)
    }
  })

  it("l'écran Bienvenue affiche les commandes de la marketplace et du plugin, et la phrase traduite", () => {
    const m = readJson('.claude-plugin/marketplace.json')
    const welcome = readFileSync(join(root, 'web/src/components/Welcome.tsx'), 'utf8')
    const add = '/plugin marketplace add GNoChance/HoloHQ'
    const install = `/plugin install ${readJson('plugin/.claude-plugin/plugin.json').name}@${m.name}`
    expect(install).toBe('/plugin install holohq@holohq')
    expect(welcome).toContain(`'${add}'`)
    expect(welcome).toContain(`'${install}'`)
    expect(welcome).toContain("t('welcome.skillsRequirements')")
    for (const lang of ['en', 'fr']) {
      const dict = readFileSync(join(root, `web/src/i18n/${lang}.ts`), 'utf8')
      expect(dict, lang).toContain("'welcome.skillsRequirements':")
    }
    const readme = readFileSync(join(root, 'plugin/README.md'), 'utf8')
    expect(readme).toContain(add)
    expect(readme).toContain(install)
  })
})

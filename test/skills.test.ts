import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { TEST_CONFIG as DEFAULTS } from './helpers/config.js'
import { listSkills, SKILL_NAME } from '../server/skills.js'

const root = await mkdtemp(join(tmpdir(), 'holohq-skills-'))
afterAll(() => rm(root, { recursive: true, force: true }))

async function skill(base: string, name: string, content: string): Promise<void> {
  await mkdir(join(base, name), { recursive: true })
  await writeFile(join(base, name, 'SKILL.md'), content)
}

describe('listSkills', () => {
  it('projet + global, chemin avec espace et accent, doublon, sans frontmatter', async () => {
    const proj = join(root, 'Café x y')
    const pdir = join(proj, '.claude', 'skills')
    const gdir = join(root, 'global')
    await skill(pdir, 'avant-push', '---\nname: avant-push\ndescription: "Contrôle avant push"\n---\ncorps')
    await skill(pdir, 'reprise', "---\nname: reprise\ndescription: 'version projet'\n---\n")
    await skill(pdir, 'cassee', 'pas de frontmatter')
    await skill(gdir, 'reprise', '---\nname: reprise\ndescription: version globale\n---\n')
    await skill(gdir, 'fin-session', '---\r\nname: fin-session\r\ndescription: Clôture\r\n---\r\n')
    const cfg = { ...DEFAULTS, allowedOrigins: [], globalSkillsDir: gdir, skills: { resume: 'reprise', wrapUp: 'fin-session', kickoff: 'absente' } }
    const out = await listSkills(proj, cfg)
    expect(out).toEqual([
      { name: 'avant-push', description: 'Contrôle avant push', scope: 'projet' },
      { name: 'reprise', description: 'version projet', scope: 'projet' },
      { name: 'fin-session', description: 'Clôture', scope: 'global' },
    ])
  })

  it('pas de dossier skills : seulement les globales', async () => {
    const gdir = join(root, 'g2')
    await skill(gdir, 'reprise', '---\nname: reprise\ndescription: d\n---\n')
    const out = await listSkills(join(root, 'inexistant'), { ...DEFAULTS, allowedOrigins: [], globalSkillsDir: gdir, skills: { resume: 'reprise', wrapUp: 'holohq:wrap-up', kickoff: 'holohq:kickoff' } })
    expect(out).toEqual([
      { name: 'reprise', description: 'd', scope: 'global' },
      { name: 'holohq:wrap-up', description: '', scope: 'plugin' },
      { name: 'holohq:kickoff', description: '', scope: 'plugin' },
    ])
  })

  it('skills configurées : plugin sans vérification disque, globale lue dans le dossier global', async () => {
    const gdir = join(root, 'g3')
    await skill(gdir, 'fin-session', '---\nname: fin-session\ndescription: Clôture\n---\n')
    const out = await listSkills(join(root, 'inexistant'), { ...DEFAULTS, allowedOrigins: [], globalSkillsDir: gdir, skills: { resume: 'holohq:catch-up', wrapUp: 'fin-session', kickoff: 'holohq:kickoff' } })
    expect(out).toContainEqual({ name: 'holohq:catch-up', description: '', scope: 'plugin' })
    expect(out).toContainEqual({ name: 'fin-session', description: 'Clôture', scope: 'global' })
  })

  it('nom hors liste blanche ou différent du dossier : ignoré', async () => {
    const proj = join(root, 'p3')
    const pdir = join(proj, '.claude', 'skills')
    await skill(pdir, 'semi', '---\nname: "x;"\ndescription: d\n---\n')
    await skill(pdir, 'quote', '---\nname: \'x" calc\'\ndescription: d\n---\n')
    await skill(pdir, 'dossier', '---\nname: autre\ndescription: d\n---\n')
    await skill(pdir, 'ok.v-2', '---\nname: ok.v-2\ndescription: d\n---\n')
    const out = await listSkills(proj, { ...DEFAULTS, allowedOrigins: [], globalSkillsDir: join(root, 'none'), skills: { resume: 'holohq:catch-up', wrapUp: 'holohq:wrap-up', kickoff: 'holohq:kickoff' } })
    expect(out.filter((s) => s.scope === 'projet').map((s) => s.name)).toEqual(['ok.v-2'])
  })
})

describe('SKILL_NAME', () => {
  it('accepte une skill simple ou de plugin, refuse le reste', () => {
    for (const ok of ['reprise', 'holohq:catch-up']) expect(SKILL_NAME.test(ok)).toBe(true)
    for (const bad of ['a:b:c', ':x', 'x;y', 'holohq:']) expect(SKILL_NAME.test(bad)).toBe(false)
  })
})

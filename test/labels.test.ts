import { describe, expect, it } from 'vitest'
import type { Run } from '../server/exec.js'
import { LABEL_SETS } from '../shared/labels.js'
import { ensureLabels, standardLabels } from '../server/github/labels.js'

const repo = { owner: 'octocat', name: 'x' }
const recorder = (existing: string[]) => {
  const calls: string[][] = []
  const run: Run = async (_cmd, args) => {
    calls.push(args)
    if (args[0] === 'label' && args[1] === 'list') return { stdout: JSON.stringify(existing.map((name) => ({ name }))), stderr: '', code: 0 }
    return { stdout: '', stderr: '', code: 0 }
  }
  return { run, calls }
}

describe('ensureLabels', () => {
  it('crée seulement les manquants, jamais edit/delete', async () => {
    const { run, calls } = recorder(['bug', 'idée'])
    await ensureLabels(run, repo, LABEL_SETS.fr, ['idée', 'effort:S'])
    const creates = calls.filter((a) => a[1] === 'create')
    expect(creates).toHaveLength(1)
    expect(creates[0]).toEqual(expect.arrayContaining(['label', 'create', 'effort:S', '--color', '22c55e']))
    expect(calls.some((a) => a[1] === 'edit' || a[1] === 'delete')).toBe(false)
  })
  it('thème:* créé à la demande en #64748b', async () => {
    const { run, calls } = recorder([])
    await ensureLabels(run, repo, LABEL_SETS.fr, ['thème:jeux'])
    expect(calls.find((a) => a[1] === 'create')).toEqual(expect.arrayContaining(['thème:jeux', '--color', '64748b']))
  })
  it('theme:* créé à la demande avec le jeu anglais', async () => {
    const { run, calls } = recorder([])
    await ensureLabels(run, repo, LABEL_SETS.en, ['theme:games'])
    expect(calls.find((a) => a[1] === 'create')).toEqual(expect.arrayContaining(['theme:games', '--color', '64748b', '--description', 'Theme']))
  })
  it('couleurs standard et noms selon le jeu', () => {
    const fr = standardLabels(LABEL_SETS.fr)
    expect(fr.find((l) => l.name === 'journal')!.color).toBe('0ea5e9')
    expect(fr.find((l) => l.name === 'bug')!.color).toBe('d73a4a')
    expect(fr.map((l) => l.name)).toEqual(['idée', 'bug', 'effort:S', 'effort:M', 'effort:L', 'impact:fort', 'impact:moyen', 'impact:faible', 'journal'])
    expect(standardLabels(LABEL_SETS.en).map((l) => l.name)).toEqual(['idea', 'bug', 'effort:S', 'effort:M', 'effort:L', 'impact:high', 'impact:medium', 'impact:low', 'journal'])
  })
})

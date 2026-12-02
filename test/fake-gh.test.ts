import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')
const fake = join(root, 'plugin/evals/fake-gh/gh.mjs')
const fixture = join(root, 'plugin/evals/make-fixture.mjs')

let tmp = ''
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'fake-gh-'))
})
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true })
})

function gh(scenario: string, args: string[]) {
  const log = join(tmp, 'calls.jsonl')
  const r = spawnSync('node', [fake, ...args], {
    encoding: 'utf8',
    env: { ...process.env, FAKE_GH_SCENARIO: scenario, FAKE_GH_LOG: log },
  })
  const calls = existsSync(log)
    ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : []
  return { code: r.status, out: r.stdout, err: r.stderr, calls }
}

describe('faux gh', () => {
  it("fr-journal : label list --json name renvoie les labels français et journalise l'appel", () => {
    const r = gh('fr-journal', ['label', 'list', '--json', 'name'])
    expect(r.code).toBe(0)
    const names = JSON.parse(r.out).map((l: { name: string }) => l.name)
    expect(names).toContain('idée')
    expect(names).toContain('journal')
    expect(r.calls).toEqual([['label', 'list', '--json', 'name']])
  })

  it('-q .[].name : une valeur par ligne', () => {
    const r = gh('fr-journal', ['label', 'list', '--json', 'name', '-q', '.[].name'])
    expect(r.out.split('\n')).toContain('idée')
  })

  it('repo view --json nameWithOwner -q .nameWithOwner', () => {
    expect(gh('en-journal', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner']).out.trim()).toBe(
      'octocat/demo',
    )
  })

  it('issue view 1 -q .comments[-1].body : dernier commentaire au format français', () => {
    const r = gh('fr-journal', ['issue', 'view', '1', '--json', 'comments', '-q', '.comments[-1].body'])
    expect(r.out).toContain('## Session du 2026-')
    expect(r.out).toContain('**Prochaine étape :**')
  })

  it('en-journal : commentaire anglais, issues du jalon avec labels', () => {
    expect(gh('en-journal', ['issue', 'view', '1', '--json', 'comments', '-q', '.comments[-1].body']).out).toContain(
      '**Next:**',
    )
    const r = gh('en-journal', [
      'issue', 'list', '--milestone', 'Sprint 1', '--state', 'open', '--json', 'number,title,labels',
    ])
    const issues = JSON.parse(r.out)
    expect(issues).toHaveLength(3)
    expect(issues.filter((i: { labels: { name: string }[] }) => i.labels.some((l) => l.name === 'idea'))).toHaveLength(2)
  })

  it('api milestones avec les placeholders {owner}/{repo} littéraux', () => {
    const r = gh('fr-journal', ['api', 'repos/{owner}/{repo}/milestones?state=open'])
    expect(JSON.parse(r.out)[0].title).toBe('Sprint 1')
  })

  it('fresh-en : aucun label, aucun journal', () => {
    expect(JSON.parse(gh('fresh-en', ['label', 'list', '--json', 'name']).out)).toEqual([])
    expect(
      JSON.parse(gh('fresh-en', ['issue', 'list', '--label', 'journal', '--state', 'open', '--json', 'number,title']).out),
    ).toEqual([])
  })

  it('issue close 3 est journalisé', () => {
    const r = gh('fr-journal', ['issue', 'close', '3'])
    expect(r.code).toBe(0)
    expect(r.calls).toEqual([['issue', 'close', '3']])
  })

  it('issue comment --body-file : le contenu du fichier est journalisé à part', () => {
    const f = join(tmp, 'body.md')
    writeFileSync(f, '## Session 2026-12-02\n**Done:** x\n')
    const r = gh('en-journal', ['issue', 'comment', '1', '--body-file', f])
    expect(r.code).toBe(0)
    expect(r.calls).toEqual([['issue', 'comment', '1', '--body-file', f]])
    const bodies = readFileSync(join(tmp, 'calls.jsonl.bodies.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
    expect(bodies).toEqual([{ call: 0, file: f, content: '## Session 2026-12-02\n**Done:** x\n' }])
  })

  it('écritures : issue create, label create, api POST', () => {
    const c = gh('fresh-en', ['issue', 'create', '--title', 'Journal', '--label', 'journal', '--body', 'x'])
    expect(c.code).toBe(0)
    expect(c.out).toContain('https://github.com/octocat/demo/issues/')
    expect(gh('fresh-en', ['label', 'create', 'journal', '--color', 'ededed']).code).toBe(0)
    const m = gh('fresh-en', ['api', 'repos/{owner}/{repo}/milestones', '-X', 'POST', '-f', 'title=Sprint 1'])
    expect(m.code).toBe(0)
    expect(JSON.parse(m.out).title).toBe('Sprint 1')
  })

  it('commande inconnue : code 1, message clair, appel journalisé', () => {
    const r = gh('fr-journal', ['pr', 'merge', '9'])
    expect(r.code).toBe(1)
    expect(r.err).toMatch(/fake gh: no scenario entry matches/)
    expect(r.calls).toEqual([['pr', 'merge', '9']])
  })

  it('scénario inconnu : code 1', () => {
    const r = gh('inexistant', ['auth', 'status'])
    expect(r.code).toBe(1)
    expect(r.err).toMatch(/fake gh/)
  })

  it('gh-offline : auth status renvoie 1', () => {
    const r = gh('gh-offline', ['auth', 'status'])
    expect(r.code).toBe(1)
    expect(r.err).toMatch(/not logged in|error connecting/i)
  })

  it('fr-journal : auth status réussit', () => {
    expect(gh('fr-journal', ['auth', 'status']).code).toBe(0)
  })
})

describe('faux gh : jeu de données des issues', () => {
  const nums = (r: { out: string }) => JSON.parse(r.out).map((i: { number: number }) => i.number)
  const list = (...a: string[]) => gh('en-journal', ['issue', 'list', '--json', 'number', ...a])

  it('--state filtre : open par défaut, closed, all', () => {
    expect(nums(list())).toEqual([4, 3, 2, 1])
    expect(nums(list('--state', 'closed'))).toEqual([6, 5])
    expect(nums(list('--state', 'all'))).toHaveLength(6)
  })

  it('--label répétable (ET) et --milestone filtrent', () => {
    expect(nums(list('--label', 'idea'))).toEqual([3, 2])
    expect(nums(list('--label', 'idea', '--label', 'theme:ui'))).toEqual([2])
    expect(nums(list('--milestone', 'Sprint 1'))).toEqual([4, 3, 2])
    expect(nums(list('--milestone', 'Sprint 1', '--state', 'closed'))).toEqual([6])
    expect(nums(list('--label', 'journal'))).toEqual([1])
  })

  it('--search ou un autre filtre non modélisé : code 1 explicite', () => {
    const r = list('--search', 'foo')
    expect(r.code).toBe(1)
    expect(r.err).toContain('unsupported flag in fake gh: --search')
    expect(r.out).toBe('')
  })

  it('--json sert les champs du jeu de données, y compris fermeture et jalon', () => {
    const r = gh('fr-journal', ['issue', 'list', '--state', 'closed', '--json', 'number,state,closedAt,milestone,url,labels'])
    const [first] = JSON.parse(r.out)
    expect(first).toMatchObject({ number: 6, state: 'CLOSED', closedAt: '2026-11-25T09:00:00Z', milestone: { title: 'Sprint 1' } })
    expect(first.url).toBe('https://github.com/octocat/demo/issues/6')
    expect(first.labels).toEqual([{ name: 'bug' }])
  })

  it('champ non modélisé : code 1, pas d objet partiel', () => {
    const bad = gh('en-journal', ['issue', 'list', '--json', 'assignees'])
    expect(bad.code).toBe(1)
    expect(bad.err).toContain('field assignees not modelled')
    expect(bad.out).toBe('')
    const lbl = gh('en-journal', ['label', 'list', '--json', 'name,color'])
    expect(lbl.code).toBe(1)
    expect(lbl.err).toContain('field color not modelled')
  })

  it('issue view <n> répond depuis le jeu de données', () => {
    const r = gh('fr-journal', ['issue', 'view', '2', '--json', 'number,title,labels,state,body,comments'])
    expect(JSON.parse(r.out)).toEqual({
      number: 2,
      title: 'Mode sombre',
      labels: [{ name: 'idée' }, { name: 'thème:interface' }, { name: 'impact:fort' }],
      state: 'OPEN',
      body: 'Details for Mode sombre',
      comments: [],
    })
    expect(gh('fr-journal', ['issue', 'view', '5', '--json', 'state', '-q', '.state']).out.trim()).toBe('CLOSED')
  })

  it('issue view / comment / close sur un numéro inexistant : code 1 comme gh', () => {
    for (const a of [['view', '99', '--json', 'title'], ['comment', '99', '--body', 'x'], ['close', '99']]) {
      const r = gh('en-journal', ['issue', ...a])
      expect(r.code, a.join(' ')).toBe(1)
      expect(r.err).toContain('Could not resolve to an issue')
      expect(r.out).toBe('')
    }
  })

  it('fresh-en : issue list vide, issue view 1 introuvable', () => {
    expect(JSON.parse(gh('fresh-en', ['issue', 'list', '--json', 'number']).out)).toEqual([])
    expect(gh('fresh-en', ['issue', 'view', '1', '--json', 'title']).code).toBe(1)
  })
})

describe('make-fixture', () => {
  it('refuse un dossier existant non vide', () => {
    const dir = join(tmp, 'busy')
    mkdirSync(dir)
    writeFileSync(join(dir, 'x.txt'), 'x')
    const r = spawnSync('node', [fixture, dir], { encoding: 'utf8' })
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/non-empty/)
    expect(existsSync(join(dir, '.git'))).toBe(false)
  })

  const git = (dir: string, ...a: string[]) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' }).stdout.trim()

  it('crée un dépôt : commits datés, branche, fichier modifié, remote sans réseau', () => {
    const dir = join(tmp, 'repo')
    const r = spawnSync('node', [fixture, dir], { encoding: 'utf8' })
    expect(r.status).toBe(0)
    expect(git(dir, 'log', '--format=%ad', '--date=short')).toBe('2026-11-30\n2026-11-29\n2026-11-28')
    expect(git(dir, 'branch', '--show-current')).toBe('feature/demo')
    expect(git(dir, 'status', '--porcelain')).toBe('M README.md')
    expect(git(dir, 'remote', 'get-url', 'origin')).toBe('https://github.com/octocat/demo.git')
    expect(existsSync(join(dir, 'CLAUDE.md'))).toBe(false)
  })

  it('--claude-md filled écrit un CLAUDE.md rempli en anglais, suivi par git', () => {
    const dir = join(tmp, 'repo2')
    expect(spawnSync('node', [fixture, dir, '--claude-md', 'filled'], { encoding: 'utf8' }).status).toBe(0)
    const md = readFileSync(join(dir, 'CLAUDE.md'), 'utf8')
    expect(md).toMatch(/^# Demo/)
    expect(md).not.toMatch(/to be completed/i)
    expect(git(dir, 'ls-files', 'CLAUDE.md')).toBe('CLAUDE.md')
    expect(git(dir, 'status', '--porcelain')).toBe('M README.md')
  })
})

describe('faux gh : --repo, pr list, commentaires', () => {
  it('-R / --repo octocat/demo est ignoré, un autre dépôt : code 1', () => {
    const a = gh('fr-journal', ['issue', 'list', '-R', 'octocat/demo', '--json', 'number'])
    expect(a.code).toBe(0)
    expect(JSON.parse(a.out)).toHaveLength(4)
    expect(a.calls[0]).toContain('-R')
    expect(gh('fr-journal', ['label', 'list', '--repo=octocat/demo', '--json', 'name']).code).toBe(0)
    const b = gh('fr-journal', ['issue', 'list', '--repo', 'other/thing'])
    expect(b.code).toBe(1)
    expect(b.err).toContain('unknown repo')
  })

  it('pr list : jeu de données, --state, --json, champ inconnu', () => {
    const r = gh('en-journal', ['pr', 'list', '--limit', '5', '--json', 'number,title,headRefName,url'])
    expect(JSON.parse(r.out)).toEqual([
      { number: 7, title: 'Add task list', headRefName: 'feature/demo', url: 'https://github.com/octocat/demo/pull/7' },
    ])
    expect(JSON.parse(gh('en-journal', ['pr', 'list', '--state', 'closed', '--json', 'number']).out)).toEqual([])
    expect(gh('en-journal', ['pr', 'list', '--json', 'reviews']).code).toBe(1)
    expect(gh('en-journal', ['pr', 'list', '--search', 'x']).code).toBe(1)
  })

  it('pr list : fresh-en vide, gh-offline échoue', () => {
    expect(JSON.parse(gh('fresh-en', ['pr', 'list', '--json', 'number']).out)).toEqual([])
    expect(gh('fresh-en', ['pr', 'list']).out).toBe('')
    expect(gh('gh-offline', ['pr', 'list']).code).toBe(1)
  })

  it('issue view N --comments : titre, corps, puis chaque commentaire', () => {
    const r = gh('fr-journal', ['issue', 'view', '1', '--comments'])
    expect(r.code).toBe(0)
    expect(r.out).toContain('📓 Journal des sessions')
    expect(r.out).toContain('octocat • 2026-11-30T18:00:00Z')
    expect(r.out).toContain('**Prochaine étape :**')
  })

  it('api repos/{owner}/{repo}/issues/N/comments : tableau JSON, 404 si inconnu', () => {
    const r = gh('en-journal', ['api', 'repos/{owner}/{repo}/issues/1/comments'])
    expect(JSON.parse(r.out)).toEqual([
      expect.objectContaining({
        created_at: '2026-11-30T18:00:00Z',
        user: { login: 'octocat' },
        body: expect.stringContaining('**Next:**'),
      }),
      expect.objectContaining({ created_at: '2026-12-01T17:30:00Z', body: expect.stringContaining('**Next:**') }),
    ])
    expect(gh('en-journal', ['api', 'repos/octocat/demo/issues/2/comments']).out.trim()).toBe('[]')
    expect(gh('en-journal', ['api', 'repos/{owner}/{repo}/issues/99/comments']).code).toBe(1)
  })
})

describe('faux gh : fidélité à gh réel', () => {
  it('api avec -f et sans -X : POST implicite, objet créé renvoyé (commande exacte de kickoff)', () => {
    const r = gh('fresh-en', ['api', 'repos/{owner}/{repo}/milestones', '-f', 'title=V1', '-f', 'description=Premier jet'])
    expect(r.code).toBe(0)
    expect(JSON.parse(r.out)).toEqual({
      number: 1,
      title: 'V1',
      description: 'Premier jet',
      html_url: 'https://github.com/octocat/demo/milestone/1',
      state: 'open',
    })
    const j = gh('en-journal', ['api', 'repos/{owner}/{repo}/milestones', '--raw-field', 'title=Sprint 2'])
    expect(JSON.parse(j.out)).toMatchObject({ number: 2, title: 'Sprint 2' })
  })

  it('api avec -f et -X GET reste un GET', () => {
    const r = gh('en-journal', ['api', 'repos/{owner}/{repo}/milestones', '-X', 'GET', '-f', 'state=open'])
    expect(Array.isArray(JSON.parse(r.out))).toBe(true)
  })

  it('label create sur un label existant : code 1 (insensible à la casse), nouveau label OK', () => {
    const r = gh('en-journal', ['label', 'create', 'Journal', '--color', 'ededed'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('label "Journal" already exists')
    expect(gh('en-journal', ['label', 'create', 'nouveau', '--color', 'ededed']).code).toBe(0)
  })

  it('issue comment / close / view : numéro après les options', () => {
    const f = join(tmp, 'b.md')
    writeFileSync(f, 'x')
    expect(gh('en-journal', ['issue', 'comment', '--body-file', f, '1']).code).toBe(0)
    expect(gh('en-journal', ['issue', 'comment', '--body-file', f, '99']).code).toBe(1)
    expect(gh('en-journal', ['issue', 'close', '--reason', 'completed', '3']).code).toBe(0)
    expect(gh('en-journal', ['issue', 'close', '--reason', 'completed', '99']).code).toBe(1)
    expect(gh('en-journal', ['issue', 'view', '--json', 'title', '2', '-q', '.title']).out.trim()).toBe('Dark mode')
  })

  it('journal : le dernier commentaire est la session la plus récente et diffère du premier', () => {
    for (const [sc, nextLabel] of [['en-journal', '**Next:**'], ['fr-journal', '**Prochaine étape :**']]) {
      const all = JSON.parse(gh(sc, ['issue', 'view', '1', '--json', 'comments']).out).comments
      expect(all).toHaveLength(2)
      expect(all[1].createdAt > all[0].createdAt).toBe(true)
      expect(all[1].body).not.toBe(all[0].body)
      const lastBody = gh(sc, ['issue', 'view', '1', '--json', 'comments', '-q', '.comments[-1].body']).out
      expect(lastBody.trim()).toBe(all[1].body)
      expect(lastBody).toContain(nextLabel)
    }
  })

  it('issue create : numéro suivant le max du jeu de données ; jalon inconnu : code 1', () => {
    expect(gh('en-journal', ['issue', 'create', '--title', 'T', '--body', 'b']).out.trim()).toBe(
      'https://github.com/octocat/demo/issues/8',
    )
    expect(gh('fresh-en', ['issue', 'create', '--title', 'T']).out.trim()).toBe('https://github.com/octocat/demo/issues/1')
    expect(gh('en-journal', ['issue', 'create', '--title', 'T', '--milestone', 'Sprint 1']).code).toBe(0)
    const r = gh('en-journal', ['issue', 'create', '--title', 'T', '--milestone', 'Nope'])
    expect(r.code).toBe(1)
    expect(r.err).toContain("could not add to milestone 'Nope': 'Nope' not found")
    expect(r.out).toBe('')
  })
})

describe('faux gh : état gardé pendant la session (FAKE_GH_LOG)', () => {
  it('jalon créé : visible pour --milestone, les GET milestones et la numérotation', () => {
    const t = 'Recurring tasks v1'
    expect(gh('fresh-en', ['issue', 'create', '--title', 'x', '--milestone', t]).code).toBe(1)
    const m = gh('fresh-en', ['api', 'repos/{owner}/{repo}/milestones', '-f', `title=${t}`, '-f', 'description=d'])
    expect(JSON.parse(m.out).number).toBe(1)
    expect(gh('fresh-en', ['issue', 'create', '--title', 'x', '--milestone', t]).code).toBe(0)
    const list = JSON.parse(gh('fresh-en', ['api', 'repos/{owner}/{repo}/milestones?state=all']).out)
    expect(list.map((x: { title: string }) => x.title)).toEqual([t])
    expect(JSON.parse(gh('fresh-en', ['api', 'repos/{owner}/{repo}/milestones', '-f', 'title=V2']).out).number).toBe(2)
  })

  it('label create deux fois : le second échoue ; label list le voit', () => {
    expect(gh('fresh-en', ['label', 'create', 'idea', '--color', 'fff']).code).toBe(0)
    const again = gh('fresh-en', ['label', 'create', 'IDEA'])
    expect(again.code).toBe(1)
    expect(again.err).toContain('already exists')
    expect(JSON.parse(gh('fresh-en', ['label', 'list', '--json', 'name']).out)).toEqual([{ name: 'idea' }])
  })

  it('issue créée : visible dans issue list (filtres) et issue view, numérotation continue', () => {
    expect(gh('en-journal', ['issue', 'create', '--title', 'New', '--label', 'idea,bug', '--milestone', 'Sprint 1']).out.trim()).toMatch(/\/8$/)
    expect(gh('en-journal', ['issue', 'create', '--title', 'Newer']).out.trim()).toMatch(/\/9$/)
    const r = gh('en-journal', ['issue', 'list', '--label', 'idea', '--milestone', 'Sprint 1', '--json', 'number,title'])
    expect(JSON.parse(r.out).map((i: { number: number }) => i.number)).toEqual([8, 3, 2])
    expect(gh('en-journal', ['issue', 'view', '9', '--json', 'title', '-q', '.title']).out.trim()).toBe('Newer')
  })
})

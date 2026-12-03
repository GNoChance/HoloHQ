import { describe, expect, it } from 'vitest'
import { evidenceOf, pathTokens } from '../server/floor/evidence.js'

describe('pathTokens', () => {
  it('finds absolute paths of every form in a command', () => {
    expect(pathTokens('cd C:\\work\\demo && npm test')).toEqual(['C:\\work\\demo'])
    expect(pathTokens('git -C C:/work/demo status')).toEqual(['C:/work/demo'])
    expect(pathTokens('cd /c/work/demo; ls')).toEqual(['/c/work/demo'])
    expect(pathTokens('node x.mjs --out=/srv/demo/out > /dev/null')).toEqual(['/srv/demo/out', '/dev/null'])
    expect(pathTokens("import 'file:///C:/work/demo/a.ts'")).toEqual(['C:/work/demo/a.ts'])
  })
  it('keeps spaces in quoted or escaped paths, and never a truncated prefix of them', () => {
    expect(pathTokens('cd "C:\\My work\\demo" && ls')).toEqual(['C:\\My work\\demo'])
    expect(pathTokens("cat '/srv/my work/a.ts'")).toEqual(['/srv/my work/a.ts'])
    expect(pathTokens('cat /srv/my\\ work/a.ts')).toEqual(['/srv/my work/a.ts'])
  })
  it('reads prose: punctuation is not part of the path', () => {
    expect(pathTokens('Work from C:/work/demo. Read `C:/work/demo/a.ts`, then (/srv/x) stop.')).toEqual(['C:/work/demo/a.ts', 'C:/work/demo', '/srv/x'])
  })
  it('ignores URLs, relative paths and substitutions', () => {
    expect(pathTokens('curl https://example.com/a/b src/lib/a.ts ./x/y ~/z $HOME/w ${D}/v')).toEqual([])
  })
  it('trims punctuation in linear time', () => {
    const start = performance.now()
    expect(pathTokens('/srv/' + '.'.repeat(16_000) + 'x')).toHaveLength(1)
    expect(pathTokens('/srv/demo' + '.'.repeat(16_000))).toEqual(['/srv/demo'])
    expect(performance.now() - start).toBeLessThan(100)
  })
  it('is capped', () => {
    expect(pathTokens(Array.from({ length: 200 }, (_, i) => `/srv/p${i}`).join(' '))).toHaveLength(40)
  })
})

describe('evidenceOf', () => {
  it('reads path fields, shell commands and agent prompts; nothing else', () => {
    expect(evidenceOf('Edit', { file_path: '/srv/a.ts', new_string: 'see /srv/b.ts' })).toEqual(['/srv/a.ts'])
    expect(evidenceOf('Bash', { command: 'ls /srv/demo', description: '/srv/other' })).toEqual(['/srv/demo'])
    expect(evidenceOf('PowerShell', { command: 'cd C:\\demo' })).toEqual(['C:\\demo'])
    expect(evidenceOf('Agent', { prompt: 'Work from /srv/demo.' })).toEqual(['/srv/demo'])
    expect(evidenceOf('SendMessage', { message: 'go on in /srv/demo' })).toEqual(['/srv/demo'])
    expect(evidenceOf('SendMessage', { message: { type: 'x' } })).toEqual([])
    expect(evidenceOf('toString', {})).toEqual([])
  })
})

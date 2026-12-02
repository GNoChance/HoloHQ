import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataDir, pkgPath, pkgRoot } from '../server/paths'

describe('pkgRoot', () => {
  it('est la racine du paquet (package.json avec un name)', () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot(), 'package.json'), 'utf8')) as { name?: string }
    expect(typeof pkg.name).toBe('string')
    expect(pkg.name!.length).toBeGreaterThan(0)
  })
  it('pkgPath joint depuis la racine', () => {
    expect(pkgPath('templates')).toBe(join(pkgRoot(), 'templates'))
    expect(existsSync(pkgPath('package.json'))).toBe(true)
  })
})

describe('dataDir', () => {
  it('Windows : LOCALAPPDATA/holohq', () => {
    expect(dataDir({ LOCALAPPDATA: 'C:\\U\\AppData\\Local' }, 'win32', 'C:\\U')).toBe('C:\\U\\AppData\\Local\\holohq')
  })
  it('Windows sans LOCALAPPDATA : repli sous le home', () => {
    expect(dataDir({}, 'win32', 'C:\\U')).toBe('C:\\U\\AppData\\Local\\holohq')
  })
  it('macOS : Library/Logs', () => {
    expect(dataDir({}, 'darwin', '/Users/ada')).toBe('/Users/ada/Library/Logs/holohq')
  })
  it('Linux : XDG_STATE_HOME', () => {
    expect(dataDir({ XDG_STATE_HOME: '/s' }, 'linux', '/home/ada')).toBe('/s/holohq')
  })
  it('Linux : ~/.local/state par défaut', () => {
    expect(dataDir({}, 'linux', '/home/ada')).toBe('/home/ada/.local/state/holohq')
  })
})

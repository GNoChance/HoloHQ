import { describe, it, expect } from 'vitest'
import { resolve, sep } from 'node:path'
import { contentType, resolveStaticPath } from '../server/static'

const root = resolve('/srv/app/dist/web')
const under = (...p: string[]): string => [root, ...p].join(sep)

describe('resolveStaticPath', () => {
  it('résout un fichier sous la racine', () => {
    expect(resolveStaticPath(root, '/assets/a.js')).toBe(under('assets', 'a.js'))
  })
  it('refuse la traversée ../', () => {
    expect(resolveStaticPath(root, '/../secret.txt')).toBeNull()
    expect(resolveStaticPath(root, '/assets/../../x')).toBeNull()
  })
  it('refuse la traversée encodée et les octets nuls', () => {
    expect(resolveStaticPath(root, '/%2e%2e/%2e%2e/etc/passwd')).toBeNull()
    expect(resolveStaticPath(root, '/a%00.js')).toBeNull()
    expect(resolveStaticPath(root, '/%E0%A4%A')).toBeNull()
  })
  it('refuse un dossier voisin au préfixe identique', () => {
    expect(resolveStaticPath(root, '/../web-evil/x')).toBeNull()
  })
})

describe('contentType', () => {
  it('types usuels', () => {
    expect(contentType('a.css')).toBe('text/css; charset=utf-8')
    expect(contentType('a.bin')).toBe('application/octet-stream')
    expect(contentType('f.woff')).toBe('font/woff')
    expect(contentType('f.WOFF2')).toBe('font/woff2')
  })
})

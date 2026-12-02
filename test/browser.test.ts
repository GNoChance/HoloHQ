import { describe, expect, it } from 'vitest'
import { browserCommand } from '../server/browser'

describe('browserCommand', () => {
  const url = 'http://localhost:4242/'
  it('win32', () => expect(browserCommand('win32', url)).toEqual({ cmd: 'cmd.exe', args: ['/c', 'start', '""', url] }))
  it('darwin', () => expect(browserCommand('darwin', url)).toEqual({ cmd: 'open', args: [url] }))
  it('linux', () => expect(browserCommand('linux', url)).toEqual({ cmd: 'xdg-open', args: [url] }))
  it.each(['http://localhost:4242', 'https://localhost:4242/', 'http://evil.com/', 'http://localhost:4242/ & calc', 'http://localhost:abc/'])(
    'refuse %s',
    (u) => expect(() => browserCommand('win32', u)).toThrow(),
  )
})

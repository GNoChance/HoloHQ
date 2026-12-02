import { describe, expect, it } from 'vitest'
import { parseGithubRemote } from '../server/projects/remote.js'

describe('parseGithubRemote', () => {
  it('https avec .git', () => {
    expect(parseGithubRemote('https://github.com/octocat/my-app.git')).toEqual({ owner: 'octocat', name: 'my-app' })
  })
  it('ssh', () => {
    expect(parseGithubRemote('git@github.com:octocat/My_App.git')).toEqual({ owner: 'octocat', name: 'My_App' })
  })
  it('https sans .git et avec saut de ligne', () => {
    expect(parseGithubRemote('https://github.com/a/b\n')).toEqual({ owner: 'a', name: 'b' })
  })
  it('hors GitHub', () => {
    expect(parseGithubRemote('https://gitlab.com/x/y')).toBeNull()
    expect(parseGithubRemote('')).toBeNull()
  })
})

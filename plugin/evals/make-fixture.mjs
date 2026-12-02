#!/usr/bin/env node
// Create a throwaway git repo for skill evals: fixed-date commits, a branch, one modified tracked
// file, an `origin` URL (never contacted). Usage: node make-fixture.mjs <dir> [--claude-md filled]
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const argv = process.argv.slice(2)
const dir = argv[0] && !argv[0].startsWith('--') ? resolve(argv[0]) : null
if (!dir) {
  process.stderr.write('usage: node make-fixture.mjs <dir> [--claude-md filled]\n')
  process.exit(2)
}
if (existsSync(dir) && readdirSync(dir).length > 0) {
  process.stderr.write(`make-fixture: refusing to use a non-empty directory: ${dir}
`)
  process.exit(1)
}
const filled = argv[argv.indexOf('--claude-md') + 1] === 'filled' && argv.includes('--claude-md')

const CLAUDE_MD = `# Demo

A small demo web app that lists the day's tasks.

## Stack
- TypeScript, Node 22, Vite

## Commands
- \`npm test\`: run the tests
- \`npm run dev\`: start the dev server

## Conventions
- Small commits, one topic each.
- Tests before code.
`

const git = (args, date) =>
  execFileSync('git', ['-c', 'user.name=Octo Cat', '-c', 'user.email=octocat@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd: dir,
    stdio: 'pipe',
    env: date ? { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : process.env,
  })

mkdirSync(dir, { recursive: true })
git(['init', '-q', '-b', 'main'])
writeFileSync(join(dir, 'README.md'), '# Demo\n')
if (filled) writeFileSync(join(dir, 'CLAUDE.md'), CLAUDE_MD)
git(['add', '-A'])
git(['commit', '-q', '-m', 'chore: initial commit'], '2026-11-28T10:00:00')
writeFileSync(join(dir, 'app.js'), 'console.log("demo")\n')
git(['add', '-A'])
git(['commit', '-q', '-m', 'feat: first screen'], '2026-11-29T10:00:00')
git(['checkout', '-q', '-b', 'feature/demo'])
appendFileSync(join(dir, 'app.js'), 'console.log("list")\n')
git(['add', '-A'])
git(['commit', '-q', '-m', 'feat: task list'], '2026-11-30T10:00:00')
git(['remote', 'add', 'origin', 'https://github.com/octocat/demo.git'])
appendFileSync(join(dir, 'README.md'), '\nWork in progress.\n') // modified, not committed
process.stdout.write(`fixture ready: ${dir}\n`)

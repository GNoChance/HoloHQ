// Verifies the npm package as a user would get it: file list, install into an
// empty directory, --version, demo start, first-run start. No dependencies.
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

const REQUIRED = [
  'bin/holohq.js',
  'dist/server/server/cli/main.js',
  'dist/server/server/index.js',
  'dist/web/index.html',
  'templates/en/CLAUDE.md',
  'templates/fr/CLAUDE.md',
  'scripts/autostart.ps1',
  'LICENSE',
]
const FORBIDDEN_PREFIXES = ['docs/', 'test/', 'plugin/evals/', '.superpowers/', 'web/src/', 'server/']

function fail(msg) {
  throw new Error(msg)
}

// npm is a .cmd shim on Windows and Node >= 20 refuses to spawn it without a
// shell. Run npm's own JS entry point with the current node instead.
function npmCommand() {
  const fromEnv = process.env.npm_execpath
  if (fromEnv && /\.c?js$/.test(fromEnv) && fs.existsSync(fromEnv)) return [process.execPath, [fromEnv]]
  const nodeDir = path.dirname(process.execPath)
  const candidates = [
    path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ]
  const found = candidates.find((c) => fs.existsSync(c))
  if (found) return [process.execPath, [found]]
  if (process.platform === 'win32') fail('cannot locate npm-cli.js; run via "npm run pack:check"')
  return ['npm', []]
}
const [npmBin, npmPre] = npmCommand()
const npm = (args, cwd) =>
  execFileSync(npmBin, [...npmPre, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })
}

// One-shot request without keep-alive sockets (agent: false + Connection: close).
function get(port, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: urlPath, agent: false, headers: { Host: `localhost:${port}`, Connection: 'close' } },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (body += c))
        res.on('end', () => resolve({ status: res.statusCode, body }))
      },
    )
    req.setTimeout(5000, () => req.destroy(new Error('timeout')))
    req.on('error', reject)
  })
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function withServer(entry, args, env, fn) {
  const port = await freePort()
  let output = ''
  const child = spawn(process.execPath, [entry, ...args, '--no-open', '--port', String(port)], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true,
  })
  child.stdout.on('data', (d) => (output += d))
  child.stderr.on('data', (d) => (output += d))
  let exited = false
  child.on('exit', () => (exited = true))
  try {
    const deadline = Date.now() + 20000
    let health
    while (Date.now() < deadline) {
      if (exited) fail(`server exited early:\n${output}`)
      try {
        const r = await get(port, '/api/health')
        if (r.status === 200) {
          health = JSON.parse(r.body)
          break
        }
      } catch {
        // not up yet
      }
      await sleep(250)
    }
    if (!health) fail(`server did not answer /api/health within 20s:\n${output}`)
    if (health.ok !== true || health.app !== 'holohq') fail(`unexpected health: ${JSON.stringify(health)}`)
    await fn(port, health)
  } finally {
    child.kill()
    if (!exited) await new Promise((r) => child.once('exit', r))
  }
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'holohq-pack-'))
  try {
    // 1. file list
    const dry = JSON.parse(npm(['pack', '--json', '--dry-run'], root))
    const files = dry[0].files.map((f) => f.path.replace(/\\/g, '/'))
    for (const req of REQUIRED) if (!files.includes(req)) fail(`missing from package: ${req}`)
    for (const f of files) {
      const bad = FORBIDDEN_PREFIXES.find((p) => f.startsWith(p))
      if (bad) fail(`forbidden path in package: ${f} (${bad})`)
    }
    console.log(`pack-check: ${files.length} files in package, required files present`)

    // 2. pack + install into an empty directory
    const packDir = path.join(tmp, 'pack')
    const installDir = path.join(tmp, 'install')
    fs.mkdirSync(packDir)
    fs.mkdirSync(installDir)
    const packed = JSON.parse(npm(['pack', '--json', '--pack-destination', packDir], root))
    const tgz = path.join(packDir, packed[0].filename)
    npm(['init', '-y'], installDir)
    npm(['install', '--no-audit', '--no-fund', tgz], installDir)
    const entry = path.join(installDir, 'node_modules', pkg.name, 'bin', 'holohq.js')
    if (!fs.existsSync(entry)) fail(`installed entry point not found: ${entry}`)
    console.log('pack-check: installed into empty directory')

    // Isolate every location the child could write to.
    const home = path.join(tmp, 'home')
    fs.mkdirSync(home)
    const absentDir = path.join(tmp, 'absent')
    const configPath = path.join(absentDir, 'config.json')
    const env = {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
      XDG_STATE_HOME: path.join(home, 'state'),
      HOLOHQ_CONFIG: configPath,
    }

    // 3. version
    const version = execFileSync(process.execPath, [entry, '--version'], { env, encoding: 'utf8' }).trim()
    if (!version.includes(pkg.version)) fail(`--version printed "${version}", expected ${pkg.version}`)
    console.log(`pack-check: --version ${version}`)

    // 4. demo start
    await withServer(entry, ['--demo'], env, async (port, health) => {
      if (health.demo !== true) fail(`demo health should report demo:true, got ${JSON.stringify(health)}`)
      const r = await get(port, '/api/home')
      if (r.status !== 200) fail(`/api/home answered ${r.status} in demo mode`)
    })
    console.log('pack-check: demo start OK (/api/health, /api/home)')

    // 5. first run: firstRun true, no config written
    await withServer(entry, [], env, async (port) => {
      const r = await get(port, '/api/config')
      if (r.status !== 200) fail(`/api/config answered ${r.status}`)
      const cfg = JSON.parse(r.body)
      if (cfg.firstRun !== true) fail(`expected firstRun:true, got ${JSON.stringify(cfg)}`)
    })
    if (fs.existsSync(configPath)) fail('first run created a config file')
    console.log('pack-check: first-run start OK (firstRun:true, no config written)')

    console.log('pack-check: OK')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(`pack-check: FAILED: ${err.message}`)
    process.exit(1)
  },
)

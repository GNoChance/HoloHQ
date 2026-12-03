#!/usr/bin/env node
// Dev tool (not in the npm package): regenerates the README visuals in docs/assets/ from the demo mode.
//   node scripts/capture.mjs [--chrome <path>] [--encoder-dir <dir>] [--port 4250] [--out docs/assets]
// - Starts `bin/holohq.js --demo` and a headless Chrome, driven over the DevTools Protocol (Node's global WebSocket).
// - The GIF is encoded with `gifenc` + `pngjs`, which are NOT dependencies of the repo: install them anywhere
//   (`npm i gifenc pngjs` in a temp folder) and pass that folder with --encoder-dir.
// Requires Node >= 22 and a Chrome/Chromium install.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : def
}
const PORT = Number(opt('port', '4250'))
const DEBUG_PORT = Number(opt('debug-port', '9333'))
const OUT = path.resolve(root, opt('out', 'docs/assets'))
const ENCODER_DIR = opt('encoder-dir', process.env.HOLOHQ_ENCODER_DIR)
const BASE = `http://localhost:${PORT}/`

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function findChrome() {
  const given = opt('chrome')
  if (given) return given
  const candidates = {
    win32: [
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      path.join(process.env.LOCALAPPDATA ?? '', 'Google/Chrome/Application/chrome.exe'),
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ],
    darwin: [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ],
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
  }[process.platform] ?? []
  const found = candidates.find((p) => p && fs.existsSync(p))
  if (!found) throw new Error('Chrome not found: pass --chrome <path>')
  return found
}

async function loadEncoders() {
  if (!ENCODER_DIR) throw new Error('GIF encoding needs gifenc and pngjs: npm i gifenc pngjs in a temp folder, then pass --encoder-dir <folder>')
  const req = createRequire(path.join(path.resolve(ENCODER_DIR), 'noop.js'))
  const gifenc = await import(pathToFileURL(req.resolve('gifenc')).href)
  const png = await import(pathToFileURL(req.resolve('pngjs')).href)
  return { gifenc: gifenc.default ?? gifenc, PNG: (png.default ?? png).PNG }
}

/** Minimal CDP client over the global WebSocket. */
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((res, rej) => {
    ws.onopen = res
    ws.onerror = () => rej(new Error('CDP websocket failed'))
  })
  let id = 0
  const pending = new Map()
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data)
    if (m.method && api.onEvent) api.onEvent(m.method, m.params)
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id)
      pending.delete(m.id)
      m.error ? rej(new Error(`${m.error.message}`)) : res(m.result)
    }
  }
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const i = ++id
      pending.set(i, { res, rej })
      ws.send(JSON.stringify({ id: i, method, params }))
    })
  const api = { send, close: () => ws.close(), onEvent: null }
  return api
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const { gifenc, PNG } = await loadEncoders()
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'holohq-capture-'))
  const procs = []
  let cdp
  try {
    // 1. Demo server (fictional projects, no real git/gh calls).
    const server = spawn(process.execPath, [path.join(root, 'bin/holohq.js'), '--demo', '--no-open', '--port', String(PORT), '--lang', 'en'], { cwd: root, stdio: 'ignore' })
    procs.push(server)
    for (let i = 0; ; i++) {
      try {
        if ((await fetch(`${BASE}api/config`)).ok) break
      } catch { /* not up yet */ }
      if (i > 60) throw new Error('demo server did not start')
      await sleep(500)
    }

    // 2. Headless Chrome.
    const chrome = spawn(findChrome(), [
      '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${path.join(tmp, 'profile')}`,
      '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
      '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl',
      '--window-size=1440,900', 'about:blank',
    ], { stdio: 'ignore' })
    procs.push(chrome)
    let target
    for (let i = 0; !target; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json()
        target = list.find((t) => t.type === 'page')
      } catch { /* not up yet */ }
      if (!target && i > 60) throw new Error('Chrome did not start')
      if (!target) await sleep(500)
    }
    cdp = await connect(target.webSocketDebuggerUrl)
    const { send } = cdp
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await send('Emulation.setFocusEmulationEnabled', { enabled: true }) // the globe animates only while the window has focus
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })

    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'evaluate failed')
      return r.result.value
    }
    const waitFor = async (expression, what, ms = 30000) => {
      const end = Date.now() + ms
      while (Date.now() < end) {
        if (await evaluate(expression).catch(() => false)) return
        await sleep(250)
      }
      throw new Error(`timeout waiting for ${what}`)
    }
    const shot = async (file, clip) => {
      const { data } = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) })
      const buf = Buffer.from(data, 'base64')
      if (file) fs.writeFileSync(file, buf)
      return buf
    }
    const navigate = async (url) => {
      await send('Page.navigate', { url })
      await sleep(500)
      await waitFor(`document.readyState === 'complete'`, 'page load')
    }
    const clickText = (selector, text) =>
      evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.includes(${JSON.stringify(text)})); if (!el) return false; el.click(); return true })()`)

    // 3. Home with the globe. Theme Holo + full effects are the defaults; seed the cache to be explicit.
    await navigate(BASE)
    await evaluate(`localStorage.setItem('holohq.ui', JSON.stringify({ language: 'en', appearance: { theme: 'holo', effects: 'full' } }))`)
    await navigate(BASE)
    await waitFor(`!!document.querySelector('.globe canvas') && document.querySelectorAll('.globe-labels .gnode').length > 0`, 'globe')
    // Not blank: read the WebGL canvas through a screenshot-independent check on the page pixels.
    await sleep(4000)
    const globeBox = JSON.parse(await evaluate(`JSON.stringify((() => { const r = document.querySelector('.globe').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })())`))
    const home = await shot(path.join(OUT, 'home.png'))
    const lit = pixelStats(PNG, await shot(null, { ...globeBox, scale: 1 }))
    if (lit.bright < 0.002) throw new Error(`globe looks blank (bright pixel ratio ${lit.bright})`)
    console.log(`home.png: ${home.length} bytes, globe bright ratio ${lit.bright.toFixed(4)}`)

    // 4. Globe GIF: ~6 s, ~10 fps, 800 px wide. Frames come from Page.startScreencast (much faster than one
    // screenshot per frame under software WebGL), cropped around the globe and resized.
    const cx = globeBox.x + globeBox.width / 2
    const cy = globeBox.y + globeBox.height / 2
    const CW = 600, CH = 384 // CSS px around the globe centre, kept clear of the HUD panels
    const DPR = 1 // screencast frames are always CSS-pixel sized, whatever the device scale factor
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await sleep(1500)
    const frames = []
    cdp.onEvent = (method, params) => {
      if (method !== 'Page.screencastFrame') return
      void send('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {})
      frames.push({ buf: Buffer.from(params.data, 'base64'), at: Date.now() })
    }
    await send('Page.startScreencast', { format: 'png', maxWidth: 2200, maxHeight: 1400, everyNthFrame: 1 })
    await sleep(6500)
    await send('Page.stopScreencast')
    cdp.onEvent = null
    const kept = []
    for (const f of frames) if (!kept.length || f.at - kept[kept.length - 1].at >= 95) kept.push(f)
    const crop = { x: Math.round((cx - CW / 2) * DPR), y: Math.round((cy - CH / 2) * DPR), w: Math.round(CW * DPR), h: Math.round(CH * DPR) }
    const gifFrames = kept.map((f) => ({ png: resize(PNG.sync.read(f.buf), crop, 800, 512), at: f.at }))
    { const h = frames[0]?.buf; if (h) console.log(`screencast frame ${h.readUInt32BE(16)}x${h.readUInt32BE(20)}`) }
    console.log(`screencast: ${frames.length} raw frames, ${kept.length} kept`)
    writeGif(gifenc, gifFrames, path.join(OUT, 'globe.gif'))
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await sleep(1000)
    // Social preview background: a square frame of the globe.
    const globePng = await shot(path.join(tmp, 'globe.png'), { x: cx - 280, y: cy - 280, width: 560, height: 560, scale: 1.4 })

    // 5. Project page (pixel-forge: journal, sprint and a small, uncluttered ideas map).
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
    // Taller viewport so the ideas map is not cut at the bottom.
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false })
    if (!(await clickText('.side-item', 'pixel-forge'))) throw new Error('project pixel-forge not found in the sidebar')
    await waitFor(`/v0\.9/i.test(document.body.innerText)`, 'project page')
    await sleep(1500)
    await shot(path.join(OUT, 'project.png'))

    // 6. Ideas view: impact/effort matrix of orbit-notes (8 ideas, 6 classified).
    if (!(await clickText('.side-item', 'orbit-notes'))) throw new Error('project orbit-notes not found in the sidebar')
    await waitFor(`/sprint 4/i.test(document.body.innerText)`, 'orbit-notes page')
    await sleep(1000)
    if (!(await clickText('[role=tab]', 'Impact'))) {
      // The ideas panel may sit under a tab or section: look for the tablist.
      throw new Error('ideas matrix tab not found')
    }
    await sleep(1500)
    await shot(path.join(OUT, 'ideas.png'))

    // 6b. The floor (Planets view, the default): ~6 s, ~10 fps, 800 px wide, cropped on the scene (taller than a usual window).
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1120, deviceScaleFactor: 1, mobile: false })
    await navigate(`${BASE}?view=floor`)
    await waitFor(`!!document.querySelector('.floor svg') && document.querySelectorAll('.floor-agent').length >= 4`, 'floor agents')
    await sleep(1500)
    const sceneBox = JSON.parse(await evaluate(`JSON.stringify((() => { const r = document.querySelector('.floor svg').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })())`))
    const floorFrames = []
    cdp.onEvent = (method, params) => {
      if (method !== 'Page.screencastFrame') return
      void send('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {})
      floorFrames.push({ buf: Buffer.from(params.data, 'base64'), at: Date.now() })
    }
    await send('Page.startScreencast', { format: 'png', maxWidth: 2200, maxHeight: 1400, everyNthFrame: 1 })
    await sleep(6500)
    await send('Page.stopScreencast')
    cdp.onEvent = null
    const floorKept = []
    for (const f of floorFrames) if (!floorKept.length || f.at - floorKept[floorKept.length - 1].at >= 95) floorKept.push(f)
    const floorCrop = { x: Math.round(sceneBox.x), y: Math.round(sceneBox.y), w: Math.round(sceneBox.width), h: Math.round(sceneBox.height) }
    const floorH = Math.round((800 * floorCrop.h) / floorCrop.w)
    console.log(`floor screencast: ${floorFrames.length} raw frames, ${floorKept.length} kept, scene ${floorCrop.w}x${floorCrop.h}`)
    writeGif(gifenc, floorKept.map((f) => ({ png: resize(PNG.sync.read(f.buf), floorCrop, 800, floorH), at: f.at })), path.join(OUT, 'floor.gif'))

    // 7. Social preview 1280x640: generated page with the globe frame as background.
    const social = path.join(tmp, 'social.html')
    fs.writeFileSync(social, socialHtml(globePng.toString('base64')))
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 640, deviceScaleFactor: 1, mobile: false })
    await navigate(pathToFileURL(social).href)
    await sleep(800)
    await shot(path.join(OUT, 'social-preview.png'))
    console.log('done:', OUT)
  } finally {
    cdp?.close()
    for (const p of procs) {
      try {
        if (process.platform === 'win32' && p.pid) spawn('taskkill', ['/pid', String(p.pid), '/t', '/f'], { stdio: 'ignore' })
        else p.kill('SIGKILL')
      } catch { /* already gone */ }
    }
    await sleep(1500)
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
  }
}

/** Share of clearly lit pixels (the globe's lines and nodes) on a dark background. */
function pixelStats(PNG, buf) {
  const { data, width, height } = PNG.sync.read(buf)
  let bright = 0
  for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 240) bright++
  return { bright: bright / (width * height) }
}

/** Bilinear crop + resize of a decoded PNG to w x h. */
function resize(png, c, w, h) {
  const out = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    const sy = c.y + ((y + 0.5) * c.h) / h - 0.5
    const y0 = Math.max(0, Math.floor(sy)), y1 = Math.min(png.height - 1, y0 + 1), fy = Math.min(1, Math.max(0, sy - y0))
    for (let x = 0; x < w; x++) {
      const sx = c.x + ((x + 0.5) * c.w) / w - 0.5
      const x0 = Math.max(0, Math.floor(sx)), x1 = Math.min(png.width - 1, x0 + 1), fx = Math.min(1, Math.max(0, sx - x0))
      for (let k = 0; k < 4; k++) {
        const p = (xx, yy) => png.data[(yy * png.width + xx) * 4 + k]
        const top = p(x0, y0) * (1 - fx) + p(x1, y0) * fx
        const bot = p(x0, y1) * (1 - fx) + p(x1, y1) * fx
        out[(y * w + x) * 4 + k] = top * (1 - fy) + bot * fy
      }
    }
  }
  return { data: out, width: w, height: h }
}

function writeGif({ GIFEncoder, quantize, applyPalette }, frames, file) {
  if (!frames.length) throw new Error(`no frames captured for ${path.basename(file)}`)
  const name = path.basename(file)
  const { width, height } = frames[0].png
  // One palette from a handful of frames (every 6th), RGB565.
  const sample = frames.filter((_, i) => i % 6 === 0).map((f) => f.png.data)
  const merged = new Uint8Array(sample.reduce((n, d) => n + d.length, 0))
  let o = 0
  for (const d of sample) { merged.set(d, o); o += d.length }
  const palette = quantize(merged, 256, { format: 'rgb565' })
  const gif = GIFEncoder()
  frames.forEach((f, i) => {
    const next = frames[i + 1]?.at ?? f.at + 100
    const delay = Math.max(20, Math.round(next - f.at)) // real elapsed time, so the playback speed matches
    gif.writeFrame(applyPalette(f.png.data, palette, 'rgb565'), width, height, { palette: i === 0 ? palette : undefined, delay, repeat: 0 })
  })
  gif.finish()
  fs.writeFileSync(file, gif.bytes())
  const total = frames.reduce((s, f, i) => s + Math.max(20, Math.round((frames[i + 1]?.at ?? f.at + 100) - f.at)), 0)
  console.log(`${name}: ${frames.length} frames, ${(total / 1000).toFixed(1)} s, ${width}x${height}, ${(gif.bytes().length / 1024).toFixed(0)} KB`)
}

function socialHtml(globeB64) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:1280px;height:640px;overflow:hidden;background:#020509}
body{position:relative;font-family:"Segoe UI",system-ui,-apple-system,sans-serif;background:radial-gradient(circle at 72% 50%,#0c3247 0%,#020509 68%)}
.globe{position:absolute;right:-30px;top:50%;width:700px;height:700px;transform:translateY(-50%);object-fit:cover;-webkit-mask-image:radial-gradient(circle,#000 48%,transparent 72%);mask-image:radial-gradient(circle,#000 48%,transparent 72%)}
.text{position:absolute;left:84px;top:50%;transform:translateY(-50%);width:760px}
.tag{font-family:Consolas,"SFMono-Regular",monospace;font-size:16px;letter-spacing:.3em;color:#ffb547;margin-bottom:22px}
h1{margin:0;font-size:116px;line-height:1;letter-spacing:.06em;color:#eafaff;text-shadow:0 0 32px #4fd8ffaa,0 0 6px #4fd8ff}
.rule{width:140px;height:3px;background:#4fd8ff;margin:30px 0;box-shadow:0 0 14px #4fd8ff}
p{margin:0;font-size:29px;line-height:1.35;white-space:nowrap;color:#cfefff}
.frame{position:absolute;inset:22px;border:1px solid #4fd8ff55}
</style></head><body><img class="globe" src="data:image/png;base64,${globeB64}"><div class="frame"></div>
<div class="text"><div class="tag">LOCAL COCKPIT</div><h1>HoloHQ</h1><div class="rule"></div><p>A holographic HUD cockpit for your GitHub projects.</p></div></body></html>`
}

main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})

/* Browser checks for the download queue and the boot overlay geometry.
 *
 * Needs a dev server (VERIFY_BASE_URL=http://127.0.0.1:5173/) whose /style and /java proxy to the new server. The
 * script starts its own Range-capable file server, so a download can be paused, the page reloaded and the rest fetched
 * with `Range: bytes=<loaded>-` — exactly what a real refresh does.
 *
 *   VERIFY_BASE_URL=http://127.0.0.1:5173/ pnpm verify:downloads
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import fs from 'node:fs'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9366)
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:5173/'
const PROFILE = `/tmp/xiaochao-verify-downloads-${process.pid}`
const TOUCH = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
const SIZE = 2 * 1024 * 1024

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const payload = new Uint8Array(SIZE)
for (let i = 0; i < SIZE; i += 1) payload[i] = i % 251

const requests = []
const fileServer = createServer((req, res) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Range, If-Range',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, ETag, Accept-Ranges',
  }
  if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return }
  const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '')
  const start = match ? Number(match[1]) : 0
  if (start >= SIZE) {
    res.writeHead(416, { ...cors, 'Content-Range': `bytes */${SIZE}` }).end()
    return
  }
  const end = match && match[2] ? Math.min(Number(match[2]), SIZE - 1) : SIZE - 1
  requests.push({ start, at: Date.now() })
  res.writeHead(match ? 206 : 200, {
    ...cors,
    'Content-Type': 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    ETag: '"verify-v1"',
    'Content-Range': `bytes ${start}-${end}/${SIZE}`,
    'Content-Length': String(end - start + 1),
  })
  let at = start
  const pump = () => {
    if (res.destroyed) return
    if (at > end) { res.end(); return }
    const chunk = payload.subarray(at, Math.min(at + 16 * 1024, end + 1))
    at += chunk.byteLength
    res.write(chunk)
    setTimeout(pump, 40)
  }
  pump()
})

fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--no-proxy-server', '--disable-gpu-sandbox', '--disable-dev-shm-usage',
  '--disable-gpu', '--use-gl=swiftshader', '--no-first-run', '--no-default-browser-check',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${PROFILE}`, `--window-size=${TOUCH.width},${TOUCH.height}`, '--lang=zh-CN', 'about:blank',
], { stdio: 'ignore' })
const chromeExited = new Promise((resolve) => { chrome.once('close', resolve); chrome.once('error', resolve) })

let ws
let nextId = 0
const pending = new Map()
const results = []

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId
    const timer = setTimeout(() => {
      if (!pending.has(id)) return
      pending.delete(id)
      reject(new Error(`timeout ${method}`))
    }, 30_000)
    pending.set(id, { resolve, reject, timer })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'browser evaluation failed')
  return result.result.value
}

function check(id, ok, detail) {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`)
}

async function waitFor(expression, description, attempts = 150) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await evaluate(`!!(${expression})`)) return true
    await sleep(100)
  }
  throw new Error('timed out waiting for ' + description)
}

async function openPage(url) {
  await send('Page.navigate', { url })
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, 'the app')
  await sleep(300)
}

try {
  await new Promise((resolve) => fileServer.listen(0, '127.0.0.1', resolve))
  const address = fileServer.address()
  const fileBase = `http://127.0.0.1:${address.port}`

  let tabs
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      tabs = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()
      if (tabs.length) break
    } catch {}
    await sleep(100)
  }
  ws = new WebSocket(tabs[0].webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    const entry = message.id && pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    clearTimeout(entry.timer)
    if (message.error) entry.reject(new Error(JSON.stringify(message.error)))
    else entry.resolve(message.result)
  }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', TOUCH)
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })

  await openPage(BASE_URL)
  // Vite gives an edited module a ?t= URL; importing the plain path would create a second singleton and the tray
  // would never see these jobs. Reuse the exact URL the page already loaded.
  const attachQueue = () => evaluate(`(async () => {
    const loaded = performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => name.includes('/src/downloads.js'))
    const url = loaded.find((name) => name.includes('?t=')) || loaded[0] || '/src/downloads.js'
    const module = await import(url)
    window.__queue = module.downloads()
    return true
  })()`)
  await attachQueue()
  await evaluate(`Promise.all(window.__queue.list().map((job) => window.__queue.cancel(job.id))).then(() => { localStorage.clear(); return true })`)

  // One real download, paused by the player, surviving a reload.
  const id = `store:verify:${Date.now()}`
  await evaluate(`window.__queue.start({ id: ${JSON.stringify(id)}, url: ${JSON.stringify(fileBase + '/big.bin')}, label: '验证下载', kind: 'verify' }).catch(() => {}); true`)
  await sleep(300)
  await waitFor(`document.querySelector('.downloadBar')`, 'the download bar')
  await waitFor(`window.__queue.list().some((job) => job.loaded > 100000)`, 'some bytes')
  await waitFor(`document.querySelector('.downloadDock')`, 'the download dock')
  const pausedAt = await evaluate(`(async () => {
    const button = [...document.querySelectorAll('.downloadBarActions .downloadControl')].find((node) => node.textContent === '暂停')
    button?.click()
    await new Promise((resolve) => setTimeout(resolve, 250))
    return window.__queue.list()[0]
  })()`)
  check('DOWN-1 the bar offers pause and the queue keeps partial bytes', Boolean(pausedAt && pausedAt.loaded > 100000 && ['paused', 'downloading'].includes(pausedAt.status)), { loaded: pausedAt?.loaded, status: pausedAt?.status })
  await waitFor(`window.__queue.list().some((job) => job.status === 'paused')`, 'a paused job')
  const pausedNotice = await evaluate(`document.querySelector('.downloadNotice')?.textContent || ''`)
  check('DOWN-1b a paused job says it is paused, not lost', /下载已暂停/.test(pausedNotice) && !/上次下载已中断/.test(pausedNotice), { pausedNotice })

  // Continue, then refresh while it is downloading: this is the case the player reported.
  await evaluate(`[...document.querySelectorAll('.downloadNotice .downloadControl')].find((node) => node.textContent === '继续')?.click()`)
  await waitFor(`window.__queue.list().some((job) => job.status === 'downloading' && job.loaded > ${pausedAt.loaded})`, 'the resumed download')
  const beforeReload = await evaluate(`window.__queue.list()[0].loaded`)
  const requestsBefore = requests.length
  await openPage(BASE_URL)
  await attachQueue()
  await waitFor(`document.querySelector('.downloadNotice')`, 'the interrupted notice')
  const notice = await evaluate(`document.querySelector('.downloadNotice')?.textContent || ''`)
  check('DOWN-2 a refresh keeps the partial bytes and says so', /上次下载已中断/.test(notice) && /%/.test(notice) && /回到商城/.test(notice), { notice })

  // Re-opening the store/game reattaches to the stored bytes; that is what the notice tells the player to do.
  await evaluate(`window.__queue.start({ id: ${JSON.stringify(id)}, url: ${JSON.stringify(fileBase + '/big.bin')}, label: '验证下载', kind: 'verify' }).then((result) => { window.__doneBlob = result.blob }).catch(() => {}); true`)
  for (let attempt = 0; attempt < 200 && !requests.slice(requestsBefore).some((request) => request.start > 0); attempt += 1) await sleep(100)
  // The page's own queue is recreated on reload; wait for it to finish through the DOM instead of the old promise.
  await waitFor(`!document.querySelector('.downloadNotice') && !document.querySelector('.downloadBar')`, 'the finished download', 300).catch(() => {})
  const after = requests.slice(requestsBefore)
  const resumed = after.find((request) => request.start > 0)
  check('DOWN-3 re-opening the original page asks for the missing range', Boolean(resumed) && Math.abs(resumed.start - beforeReload) <= 32768, { beforeReload, resumedStart: resumed?.start, requests: after.length })
  const leftovers = await evaluate(`new Promise((resolve) => {
    const request = indexedDB.open('xiaochao-downloads')
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction(['jobs', 'chunks'], 'readonly')
      const jobs = tx.objectStore('jobs').count()
      const chunks = tx.objectStore('chunks').count()
      tx.oncomplete = () => resolve({ jobs: jobs.result, chunks: chunks.result })
    }
    request.onerror = () => resolve({ error: true })
  })`)
  check('DOWN-4 a finished download releases its stored chunks', leftovers.jobs === 0 && leftovers.chunks === 0, leftovers)
  const finished = await evaluate(`(async () => {
    const blob = window.__doneBlob
    if (!blob) return null
    const head = [...new Uint8Array(await blob.slice(0, 4).arrayBuffer())]
    return { size: blob.size, head }
  })()`)
  check('DOWN-5 the resumed file is complete and byte-identical at the start', Boolean(finished) && finished.size === 2097152 && finished.head.join(',') === '0,1,2,3', finished)

  // The boot/download overlay belongs to the virtual screen, not the stage. This is the geometry from the phone
  // screenshot: a narrow canvas inside a much wider stage.
  await evaluate(`(async () => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = '/style/main.css'
    document.head.append(link)
    await new Promise((resolve) => { link.onload = resolve; link.onerror = resolve })
    const stage = document.createElement('div')
    stage.id = 'verify-stage'
    stage.style.cssText = 'position:fixed;left:0;top:0;width:390px;height:844px;display:flex;align-items:center;justify-content:center;background:#111;z-index:9999'
    stage.innerHTML = '<div id="display-container" style="position:relative;flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center"><div id="display"><canvas id="canvas" style="display:block;width:200px;height:267px;background:#000"></canvas><div id="splash-screen" class="screen"><h1 class="title">启动中…</h1><div class="splash-progress-container"><progress value="30" max="100"></progress></div></div></div></div>'
    document.body.append(stage)
    return true
  })()`)
  const geometry = await evaluate(`(() => {
    const canvas = document.getElementById('canvas').getBoundingClientRect()
    const overlay = document.getElementById('splash-screen').getBoundingClientRect()
    const bar = document.querySelector('#splash-screen progress').getBoundingClientRect()
    return { canvas: { left: canvas.left, right: canvas.right, width: canvas.width }, overlay: { left: overlay.left, right: overlay.right, width: overlay.width }, bar: { left: bar.left, right: bar.right, width: bar.width } }
  })()`)
  check('BOOT-1 the boot overlay covers the virtual screen, not the stage', geometry.overlay.width <= geometry.canvas.width + 1 && geometry.overlay.left >= geometry.canvas.left - 1, geometry)
  check('BOOT-2 its progress bar stays inside the virtual screen', geometry.bar.width <= geometry.canvas.width + 1 && geometry.bar.left >= geometry.canvas.left - 1 && geometry.bar.right <= geometry.canvas.right + 1, geometry)
  const turnedDock = await evaluate(`(() => {
    const host = document.createElement('div')
    host.id = 'verify-turned'
    host.style.cssText = 'position:fixed;left:0;top:0;width:390px;height:390px;transform:translateZ(0);overflow:hidden;z-index:9999'
    document.documentElement.style.setProperty('--viewport-height', '390px')
    const rows = Array.from({ length: 12 }, (_, index) => '<div class="downloadRow"><div class="downloadRowTop"><strong>任务 ' + index + '</strong><span class="downloadRowStatus">已中断</span></div><div class="downloadTrack"><span class="downloadFill" style="width:40%"></span></div></div>').join('')
    host.innerHTML = '<div class="downloadDock" style="left:50%"><div class="downloadPanel"><div class="downloadPanelHead"><strong>下载中心</strong><button class="downloadControl">收起</button></div>' + rows + '</div></div>'
    document.body.append(host)
    const dock = host.querySelector('.downloadDock').getBoundingClientRect()
    const panel = host.querySelector('.downloadPanel').getBoundingClientRect()
    const head = host.querySelector('.downloadPanelHead').getBoundingClientRect()
    const viewport = host.getBoundingClientRect()
    return { viewport: { top: viewport.top, bottom: viewport.bottom, height: viewport.height }, dock: { top: dock.top, bottom: dock.bottom, height: dock.height }, panel: { top: panel.top, height: panel.height }, head: { top: head.top, bottom: head.bottom } }
  })()`)
  check('BOOT-3 a turned-page download center stays inside the layout viewport', turnedDock.dock.top >= turnedDock.viewport.top - 1 && turnedDock.dock.bottom <= turnedDock.viewport.bottom + 1 && turnedDock.head.top >= turnedDock.viewport.top - 1, turnedDock)
  await evaluate(`document.getElementById('verify-stage')?.remove(); document.getElementById('verify-turned')?.remove(); true`)

  // Two interrupted jobs must both be reachable and cancellable from the center opened by the notice.
  await evaluate(`window.__queue.start({ id: 'store:verify:a', url: ${JSON.stringify(fileBase + '/big.bin')}, label: '任务 A', kind: 'verify' }).catch(() => {}); window.__queue.start({ id: 'store:verify:b', url: ${JSON.stringify(fileBase + '/big.bin')}, label: '任务 B', kind: 'verify' }).catch(() => {}); true`)
  await waitFor(`window.__queue.list().some((job) => job.id === 'store:verify:a' && job.loaded > 100000)`, 'job A')
  await evaluate(`window.__queue.pause('store:verify:a'); true`)
  await waitFor(`window.__queue.list().some((job) => job.id === 'store:verify:b' && job.loaded > 100000)`, 'job B')
  await evaluate(`window.__queue.pause('store:verify:b'); true`)
  await waitFor(`document.querySelectorAll('.downloadNotice').length === 1`, 'the paused notice')
  await evaluate(`[...document.querySelectorAll('.downloadNotice .downloadControl')].find((node) => node.textContent === '详情')?.click()`)
  await waitFor(`document.querySelectorAll('.downloadPanel .downloadRow').length >= 2`, 'two rows')
  const rows = await evaluate(`document.querySelectorAll('.downloadPanel .downloadRow').length`)
  check('DOWN-6 the center opens with every interrupted job', rows >= 2, { rows })
  await evaluate(`Promise.all(['store:verify:a', 'store:verify:b'].map((id) => window.__queue.cancel(id))).then(() => true)`)
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM')
  await Promise.race([chromeExited, sleep(3000)])
  fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  fileServer.close()
}

const failed = results.filter((result) => !result.ok)
console.log(failed.length ? `${failed.length} check(s) failed` : 'all checks passed')
process.exit(failed.length ? 1 : 0)

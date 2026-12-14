/* Browser checks for the floating download ball, its recovery states and the boot overlay geometry.
 *
 * The recovery checks use games/jar/*.jar when present; a clean checkout gets a generated minimal JAR with the same
 * structure, so the script does not depend on the gitignored store fixtures.
 *
 * Needs a dev server (VERIFY_BASE_URL=http://127.0.0.1:5173/) whose /style, /config and /java proxy to the server. The
 * script serves its own Range-capable files (including real JARs from games/jar) so a download can be paused, the page
 * reloaded and the rest fetched with `Range: bytes=<loaded>-` — exactly what a real refresh does.
 *
 *   VERIFY_BASE_URL=http://127.0.0.1:5173/ pnpm verify:downloads
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9366)
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:5173/'
const PROFILE = `/tmp/xiaochao-verify-downloads-${process.pid}`
const TOUCH = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
const SIZE = 2 * 1024 * 1024
const jarPath = (name) => fileURLToPath(new URL(`../../games/jar/${name}`, import.meta.url))

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const payload = new Uint8Array(SIZE)
for (let i = 0; i < SIZE; i += 1) payload[i] = i % 251

const files = new Map()
const addFile = (path, bytes, options = {}) => files.set(path, { bytes, etag: `"verify-${path.replace(/\W/g, '')}-v1"`, ...options })
addFile('/big.bin', payload, { chunk: 16 * 1024, delay: 30 })
addFile('/slow.bin', payload, { chunk: 4 * 1024, delay: 80 })
function crc32(bytes) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** A valid stored-only JAR with a MIDlet manifest and padding, for a checkout without the gitignored game JARs. */
function makeJar(midletName, padding = 256 * 1024) {
  const encoder = new TextEncoder()
  const manifest = encoder.encode(`Manifest-Version: 1.0\r\nMIDlet-Name: ${midletName}\r\nMIDlet-Vendor: Verify\r\nMIDlet-Version: 1.0\r\nMIDlet-1: ${midletName}, , VerifyMidlet\r\n\r\n`)
  const entries = [{ name: encoder.encode('META-INF/MANIFEST.MF'), data: manifest }, { name: encoder.encode('padding.bin'), data: new Uint8Array(padding) }]
  const locals = []
  const centrals = []
  let offset = 0
  for (const entry of entries) {
    const crc = crc32(entry.data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(entry.data.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(entry.name.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(local, entry.name, entry.data)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(0, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(entry.data.length, 20)
    central.writeUInt32LE(entry.data.length, 24)
    central.writeUInt16LE(entry.name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, entry.name)
    offset += 30 + entry.name.length + entry.data.length
  }
  const centralSize = centrals.reduce((size, part) => size + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return new Uint8Array(Buffer.concat([...locals, ...centrals, end]))
}

function readJar(name, midletName) {
  const path = jarPath(name)
  return fs.existsSync(path) ? new Uint8Array(fs.readFileSync(path)) : makeJar(midletName)
}
addFile('/game-a.jar', readJar('仙剑奇侠传完美版.jar', 'Verify Game A'), { chunk: 16 * 1024, delay: 16 })
addFile('/game-b.jar', readJar('都市摩天楼.jar', 'Verify Game B'), { chunk: 4 * 1024, delay: 90 })
addFile('/sample.swf', new Uint8Array(fs.readFileSync(fileURLToPath(new URL('../../games/flash/sample-game.swf', import.meta.url)))), { chunk: 16 * 1024, delay: 8 })

const requests = []
const fileServer = createServer((req, res) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Range, If-Range',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, ETag, Accept-Ranges',
  }
  if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return }
  const url = new URL(req.url, 'http://127.0.0.1')
  const file = files.get(url.pathname)
  if (!file) { res.writeHead(404, cors).end('not found'); return }
  const size = file.bytes.length
  const requested = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '')
  const ifRange = req.headers['if-range']
  const usableRange = requested && (!ifRange || ifRange === file.etag)
  let start = usableRange ? Number(requested[1]) : 0
  if (start >= size) {
    res.writeHead(416, { ...cors, 'Content-Range': `bytes */${size}`, ETag: file.etag }).end()
    return
  }
  const end = usableRange && requested[2] ? Math.min(Number(requested[2]), size - 1) : size - 1
  requests.push({ path: url.pathname, start, at: Date.now() })
  res.writeHead(usableRange ? 206 : 200, {
    ...cors,
    'Content-Type': url.pathname.endsWith('.jar') ? 'application/java-archive' : 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    ETag: file.etag,
    'Content-Range': `bytes ${start}-${end}/${size}`,
    'Content-Length': String(end - start + 1),
  })
  let at = start
  const pump = () => {
    if (res.destroyed) return
    if (at > end) { res.end(); return }
    const part = file.bytes.subarray(at, Math.min(at + file.chunk, end + 1))
    at += part.byteLength
    res.write(part)
    setTimeout(pump, file.delay)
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
    // Await promises too: `!!promise` is always true and silently turned the JAR-install checks into no-ops.
    if (await evaluate(`(async () => Boolean(await (${expression})))()`)) return true
    await sleep(100)
  }
  throw new Error('timed out waiting for ' + description)
}

async function openPage(url) {
  await send('Page.navigate', { url })
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, 'the app')
  await sleep(300)
}

const attachQueue = () => evaluate(`(async () => {
  const loaded = performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => name.includes('/src/downloads.js'))
  const url = loaded.find((name) => name.includes('?t=')) || loaded[0] || '/src/downloads.js'
  const module = await import(url)
  window.__queue = module.downloads()
  return true
})()`)

// Notices can appear over the page and intercept the touch probes; dismiss the ones the page shows in this profile.
async function dismissNotices() {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const clicked = await evaluate(`(() => {
      const button = [...document.querySelectorAll('.adm-center-popup button')].find((node) => /知道了|关闭|以后再说/.test(node.textContent))
      if (!button) return false
      button.click()
      return true
    })()`)
    await sleep(clicked ? 350 : 250)
  }
}

const openCenter = async () => {
  const open = await evaluate(`!!document.querySelector('.downloadCenter')`)
  if (!open) {
    await waitFor(`document.querySelector('.downloadBall')`, 'the download ball')
    await evaluate(`document.querySelector('.downloadBall').click(); true`)
    await waitFor(`document.querySelector('.downloadCenter')`, 'the download center')
    await sleep(200)
  }
}

const clickAction = async (label) => {
  const clicked = await evaluate(`(() => {
    const button = [...document.querySelectorAll('.downloadCenter .downloadAction')].find((node) => node.textContent.trim() === ${JSON.stringify(label)})
    if (!button) return false
    button.click()
    return true
  })()`)
  if (!clicked) throw new Error(`no download action ${label}`)
}

const dbCounts = () => evaluate(`new Promise((resolve) => {
  const request = indexedDB.open('xiaochao-downloads')
  request.onsuccess = () => {
    const db = request.result
    if (!db.objectStoreNames.contains('jobs')) return resolve({ jobs: 0, chunks: 0 })
    const tx = db.transaction(['jobs', 'chunks'], 'readonly')
    const jobs = tx.objectStore('jobs').count()
    const chunks = tx.objectStore('chunks').count()
    tx.oncomplete = () => resolve({ jobs: jobs.result, chunks: chunks.result })
    tx.onerror = () => resolve({ error: true })
  }
  request.onerror = () => resolve({ error: true })
})`)

const clearFlash = () => evaluate(`new Promise((resolve) => {
  // Open at the same version as localFlash and create its schema: opening without a version first would leave a
  // version-0 connection behind and block the app's own upgrade to version 1.
  const request = indexedDB.open('flash-local', 1)
  request.onupgradeneeded = () => {
    const db = request.result
    if (!db.objectStoreNames.contains('games')) {
      const store = db.createObjectStore('games', { keyPath: 'id' })
      store.createIndex('dedupeKey', 'dedupeKey', { unique: true })
    }
  }
  request.onsuccess = () => {
    const db = request.result
    if (!db.objectStoreNames.contains('games')) { db.close(); resolve(true); return }
    const tx = db.transaction('games', 'readwrite')
    tx.objectStore('games').clear()
    tx.oncomplete = () => { db.close(); resolve(true) }
    tx.onerror = () => { db.close(); resolve(false) }
  }
  request.onerror = () => resolve(false)
})`)

async function cleanupJars() {
  await evaluate(`(async () => {
    try { await LocalJars.removeGroup(['验证游戏A.jar', '验证游戏B.jar']) } catch (_) {}
    return true
  })()`)
}

try {
  await new Promise((resolve) => fileServer.listen(0, '127.0.0.1', resolve))
  const fileBase = `http://127.0.0.1:${fileServer.address().port}`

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
  // Notices are dialogs over the page, and a touch probe would hit their mask. The client skips a failed check, so
  // blocking the endpoint keeps this profile free of popups across every reload.
  await send('Network.enable')
  await send('Network.setBlockedURLs', { urls: ['*api/notices*'] })
  await send('Emulation.setDeviceMetricsOverride', TOUCH)
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })

  await openPage(BASE_URL)
  // Version and announcement notices are dialogs over the page; a touch probe would hit their mask instead of the
  // ball. Dismiss existing ones and any that arrive while the checks run.
  await evaluate(`window.__noticeWatch?.disconnect(); window.__noticeWatch = new MutationObserver(() => {
    const button = [...document.querySelectorAll('.adm-center-popup button')].find((node) => /知道了|关闭|以后再说/.test(node.textContent))
    button?.click()
  }); window.__noticeWatch.observe(document.body, { childList: true, subtree: true }); true`)
  await dismissNotices()
  await attachQueue()
  await evaluate(`Promise.all(window.__queue.list().map((job) => window.__queue.cancel(job.id))).then(() => { localStorage.clear(); return true })`)
  await cleanupJars()

  // One real download, paused from the center, then resumed.
  const id = `store:verify:${Date.now()}`
  await evaluate(`window.__queue.start({ id: ${JSON.stringify(id)}, url: ${JSON.stringify(fileBase + '/big.bin')}, label: '验证下载', kind: 'verify' }).catch(() => {}); true`)
  await openCenter()
  await waitFor(`window.__queue.list().some((job) => job.loaded > 100000)`, 'some bytes')
  const pausedAt = await evaluate(`(async () => {
    const row = [...document.querySelectorAll('.downloadItem')].find((node) => node.textContent.includes('验证下载'))
    const button = [...(row?.querySelectorAll('.downloadAction') || [])].find((node) => node.textContent === '暂停')
    button?.click()
    await new Promise((resolve) => setTimeout(resolve, 250))
    return window.__queue.list()[0]
  })()`)
  check('DOWN-1 the center pauses a download and keeps its partial bytes', Boolean(pausedAt && pausedAt.loaded > 100000 && ['paused', 'downloading'].includes(pausedAt.status)), { loaded: pausedAt?.loaded, status: pausedAt?.status })
  await waitFor(`window.__queue.list().some((job) => job.status === 'paused')`, 'a paused job')
  check('DOWN-1b the row says paused instead of losing the task', await evaluate(`!!document.querySelector('.downloadItem[data-status="paused"]')`))

  await clickAction('继续')
  await waitFor(`window.__queue.list().some((job) => job.status === 'downloading' && job.loaded > ${pausedAt.loaded})`, 'the resumed download')
  const beforeReload = await evaluate(`window.__queue.list()[0].loaded`)
  const requestsBefore = requests.length
  await send('Page.reload')
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, 'the app')
  await attachQueue()
  await openCenter()
  const interruptedRow = await evaluate(`(() => {
    const row = document.querySelector('.downloadItem[data-status="interrupted"]')
    return row ? { text: row.innerText, buttons: [...row.querySelectorAll('.downloadAction')].map((node) => node.textContent) } : null
  })()`)
  check('DOWN-2 a refresh keeps the partial bytes and offers continue', Boolean(interruptedRow && interruptedRow.buttons.includes('继续')), interruptedRow)
  check('DOWN-2b the old bottom bar and "search the store again" text are gone',
    !(await evaluate(`!!document.querySelector('.downloadBar, .downloadNotice')`)) && !/回到商城/.test(JSON.stringify(interruptedRow)))

  await clickAction('继续')
  for (let attempt = 0; attempt < 200 && !requests.slice(requestsBefore).some((request) => request.start > 0); attempt += 1) await sleep(100)
  await waitFor(`window.__queue.list().some((job) => job.status === 'ready')`, 'a finished job', 300)
  const after = requests.slice(requestsBefore)
  const resumed = after.find((request) => request.path === '/big.bin' && request.start > 0)
  check('DOWN-3 continue asks for the missing range', Boolean(resumed) && Math.abs(resumed.start - beforeReload) <= 65536, { beforeReload, resumedStart: resumed?.start })

  const leftovers = await dbCounts()
  const storedBytes = await evaluate(`(async () => {
    const blob = await window.__queue.readBlob(${JSON.stringify(id)})
    if (!blob) return null
    const head = [...new Uint8Array(await blob.slice(0, 4).arrayBuffer())]
    const tail = [...new Uint8Array(await blob.slice(-4).arrayBuffer())]
    return { size: blob.size, head, tail }
  })()`)
  check('DOWN-4 a finished download keeps its bytes for the library', leftovers.jobs >= 1 && leftovers.chunks > 0 && storedBytes?.size === SIZE && storedBytes.head.join(',') === '0,1,2,3', { leftovers, storedBytes })
  check('DOWN-5 the resumed file is complete at both ends', storedBytes?.size === SIZE && storedBytes.head.join(',') === '0,1,2,3' && storedBytes.tail.join(',') === '43,44,45,46', storedBytes)
  await evaluate(`window.__queue.ack(${JSON.stringify(id)}).then(() => true)`)
  const cleared = await dbCounts()
  check('DOWN-5b acknowledging releases the chunks', cleared.jobs === 0 && cleared.chunks === 0, cleared)

  // Measures the docked half: the waves and count badge must both sit in the visible half, and the cropped state icon
  // must be gone. The waves' layer centres are what matters: their boxes are larger than the half and clip.
  const readDockedMarks = () => evaluate(`(() => {
    const dock = document.querySelector('.downloadBallDock')
    const ball = document.querySelector('.downloadBall')
    const waves = ball?.querySelector('.downloadBallWaves')
    const icon = ball?.querySelector('.downloadBallIcon svg')
    const badge = ball?.querySelector('.downloadBallCount')
    const glyph = Boolean(ball && ball.textContent.includes('↓'))
    if (!dock || !ball || !waves || !badge) return { waves: Boolean(waves), icon: Boolean(icon), badge: Boolean(badge), glyph }
    const box = ball.getBoundingClientRect()
    const pill = badge.getBoundingClientRect()
    const left = Math.max(0, box.left)
    const right = Math.min(innerWidth, box.right)
    const layers = [...waves.querySelectorAll('i')].map((node) => {
      const rect = node.getBoundingClientRect()
      return { left: rect.left, right: rect.right, animation: getComputedStyle(node).animationName }
    })
    // A layer box is 200% wide, so overlap alone is weak evidence. Hit-test a grid in the visible lower half and
    // require the waves to actually cover part of it (a clipped-away or zero-size layer yields no hits).
    const core = ball.querySelector('.downloadBallCore')?.getBoundingClientRect()
    let waveHits = 0
    if (core) {
      for (let x = Math.max(core.left, left) + 2; x <= Math.min(core.right, right) - 2; x += 3) {
        for (let y = core.top + core.height * 0.45; y <= core.bottom - 2; y += 3) {
          if (document.elementFromPoint(x, y)?.closest?.('.downloadBallWaves')) waveHits += 1
        }
      }
    }
    const inside = (rect) => rect.left >= left - 0.5 && rect.right <= right + 0.5 && rect.top >= -0.5 && rect.bottom <= innerHeight + 0.5
    return {
      side: dock.classList.contains('right') ? 'right' : 'left', docked: dock.classList.contains('docked'),
      waves: true, icon: Boolean(icon), glyph, layers: layers.length, waveHits,
      wavesInside: layers.every((layer) => layer.right > left + 0.5 && layer.left < right - 0.5),
      wavesAnimated: layers.every((layer) => layer.animation.includes('downloadBallWaveMove')),
      badgeInside: inside(pill), badgeText: badge.textContent,
      pill: { left: pill.left, right: pill.right, top: pill.top, bottom: pill.bottom },
      visible: { left, right },
    }
  })()`)

  // The ball itself: it docks after two seconds, only half stays visible, and a tap opens the center. Two jobs keep
  // the count badge on screen so its placement is checked together with the state icon.
  await evaluate(`window.__queue.start({ id: 'store:verify:ball', url: ${JSON.stringify(fileBase + '/slow.bin')}, label: '悬浮球检查', kind: 'verify' }).catch(() => {}); true`)
  await evaluate(`window.__queue.start({ id: 'store:verify:ball2', url: ${JSON.stringify(fileBase + '/big.bin')}, label: '悬浮球检查二', kind: 'verify' }).catch(() => {}); true`)
  await waitFor(`document.querySelector('.downloadBall')`, 'the ball')
  await sleep(1200)
  check('BALL-1a the ball is still out before two seconds', await evaluate(`!document.querySelector('.downloadBallDock')?.classList.contains('docked')`))
  await sleep(1200)
  const docked = await evaluate(`(() => {
    const dock = document.querySelector('.downloadBallDock')
    const ball = document.querySelector('.downloadBall').getBoundingClientRect()
    return { docked: dock?.classList.contains('docked'), side: dock?.classList.contains('right') ? 'right' : 'left', rect: { left: ball.left, right: ball.right, top: ball.top, bottom: ball.bottom }, width: innerWidth }
  })()`)
  const halfOut = docked.side === 'right' ? docked.rect.right > docked.width - 2 && docked.rect.left > docked.width - 40 : docked.rect.left < 2 && docked.rect.right < 40
  const visibleWidth = docked.side === 'right' ? docked.width - Math.max(0, docked.rect.left) : Math.min(docked.width, docked.rect.right)
  check('BALL-1 the ball docks to an edge and shows only half', docked.docked && halfOut && visibleWidth >= 24 && visibleWidth <= 34, { ...docked, visibleWidth })
  const rightMarks = await readDockedMarks()
  check('BALL-1b the docked right half shows animated waves in the visible half, no cropped icon',
    rightMarks.docked && rightMarks.side === 'right' && rightMarks.waves && !rightMarks.icon && rightMarks.layers === 3
      && rightMarks.wavesInside && rightMarks.wavesAnimated && rightMarks.waveHits > 0 && rightMarks.badgeInside
      && rightMarks.badgeText === '2' && !rightMarks.glyph, rightMarks)

  // The ball follows the pointer while dragging; it must not ease behind it. Sample the ball's centre against the
  // last pointer Y every frame during a vertical drag.
  await evaluate(`(() => {
    window.__ballLag = []
    window.__ballFinger = null
    window.__ballRec = true
    const ball = document.querySelector('.downloadBall')
    ball.addEventListener('pointermove', (event) => { window.__ballFinger = event.clientY }, true)
    const tick = () => {
      if (!window.__ballRec) return
      // Only sample once the 6 px drag deadband has been crossed: before that the ball is meant to stay still.
      if (document.querySelector('.downloadBallDock')?.hasAttribute('data-dragging') && window.__ballFinger != null) {
        const rect = ball.getBoundingClientRect()
        window.__ballLag.push(Math.abs((rect.top + rect.bottom) / 2 - window.__ballFinger))
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    return true
  })()`)
  const dragGrip = await evaluate(`(() => {
    const box = document.querySelector('.downloadBall').getBoundingClientRect()
    return { x: Math.min(innerWidth - 2, box.left + 14), y: (box.top + box.bottom) / 2 }
  })()`)
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: dragGrip.x, y: dragGrip.y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
  for (let step = 1; step <= 24; step += 1) {
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: dragGrip.x, y: dragGrip.y + (192 * step) / 24, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
    await sleep(16)
  }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(250)
  const dragStats = await evaluate(`(() => {
    window.__ballRec = false
    const sorted = [...window.__ballLag].sort((a, b) => a - b)
    return { samples: sorted.length, max: sorted.at(-1) ?? null, p95: sorted[Math.floor(sorted.length * 0.95)] ?? null }
  })()`)
  check('BALL-1d the ball stays under the finger while dragging', dragStats.samples > 10 && dragStats.max <= 6 && dragStats.p95 <= 2, dragStats)

  // Drag the ball to the left edge; after two seconds the other half is the visible one.
  const grip = await evaluate(`(() => {
    const box = document.querySelector('.downloadBall').getBoundingClientRect()
    return { x: Math.min(innerWidth - 2, box.left + 14), y: (box.top + box.bottom) / 2 }
  })()`)
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: grip.x, y: grip.y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
  await sleep(60)
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 40, y: grip.y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
  await sleep(80)
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(2300)
  const leftMarks = await readDockedMarks()
  check('BALL-1c the docked left half shows animated waves in the visible half, no cropped icon',
    leftMarks.docked && leftMarks.side === 'left' && leftMarks.waves && !leftMarks.icon && leftMarks.layers === 3
      && leftMarks.wavesInside && leftMarks.wavesAnimated && leftMarks.waveHits > 0 && leftMarks.badgeInside
      && leftMarks.badgeText === '2' && !leftMarks.glyph, leftMarks)

  // The bands must stay legible on both palettes: the first version was white-on-white in the light theme.
  const waveContrast = await evaluate(`(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const rgb = (color) => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
    }
    const luminance = ([r, g, b]) => {
      const channel = (value) => { value /= 255; return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4 }
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
    }
    const contrast = (a, b) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
      return (hi + 0.05) / (lo + 0.05)
    }
    const root = document.documentElement
    const original = root.dataset.appTheme
    const read = (theme) => {
      root.dataset.appTheme = theme
      const surface = rgb(getComputedStyle(root).getPropertyValue('--ui-surface'))
      const fills = [...document.querySelectorAll('.downloadBallWaves path')].map((node) => getComputedStyle(node).fill)
      return { surface, best: Math.max(...fills.map((fill) => contrast(rgb(fill), surface))) }
    }
    const light = read('light')
    const dark = read('dark')
    root.dataset.appTheme = original || 'dark'
    return { light, dark }
  })()`)
  check('BALL-6 docked waves keep visible contrast in light and dark themes',
    waveContrast.light.best >= 1.3 && waveContrast.dark.best >= 1.3, waveContrast)

  await evaluate(`document.querySelector('.downloadBall')?.click(); true`)
  await waitFor(`document.querySelector('.downloadCenter')`, 'the center after a tap')
  const opened = await evaluate(`({ open: !!document.querySelector('.downloadCenter'), docked: document.querySelector('.downloadBallDock')?.classList.contains('docked') })`)
  check('BALL-2 tapping opens the center and takes the ball out of the edge', opened.open && !opened.docked, opened)
  await evaluate(`[...document.querySelectorAll('.downloadCenter .downloadAction')].find((node) => node.textContent === '收起')?.click(); true`)
  await sleep(2200)
  check('BALL-3 closing docks it again after two seconds', await evaluate(`document.querySelector('.downloadBallDock')?.classList.contains('docked')`))

  // Tapping the backdrop closes the center without letting the same touch activate the page or the game below it.
  await openCenter()
  await evaluate(`(() => {
    const probe = document.createElement('button')
    probe.id = 'verify-under'
    probe.textContent = 'under'
    probe.style.cssText = 'position:fixed;left:0;top:0;width:140px;height:80px;z-index:708'
    probe.addEventListener('click', () => { window.__underClicks = (window.__underClicks || 0) + 1 })
    window.__underClicks = 0
    document.body.append(probe)
    return true
  })()`)
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 70, y: 40 }] })
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(350)
  const backdrop = await evaluate(`({ underClicks: window.__underClicks || 0, open: !!document.querySelector('.downloadCenter') })`)
  check('BACKDROP-1 a backdrop tap closes the center without clicking the content below', backdrop.underClicks === 0 && !backdrop.open, backdrop)
  await evaluate(`document.getElementById('verify-under')?.remove(); true`)

  // The ball stays out of the emulator picture: put a full-width virtual screen across the middle and check it moves.
  await evaluate(`(() => {
    const screen = document.createElement('div')
    screen.id = 'display'
    screen.style.cssText = 'position:fixed;left:0;top:220px;width:390px;height:420px;background:#000;z-index:1'
    document.body.append(screen)
    window.dispatchEvent(new Event('resize'))
    return true
  })()`)
  await sleep(1800)
  const avoided = await evaluate(`(() => {
    const ball = document.querySelector('.downloadBall').getBoundingClientRect()
    const screen = document.getElementById('display').getBoundingClientRect()
    const center = (ball.top + ball.bottom) / 2
    return { center, screenTop: screen.top, screenBottom: screen.bottom, inside: center > screen.top && center < screen.bottom }
  })()`)
  check('BALL-4 the ball stays outside the emulator screen', !avoided.inside, avoided)

  // Release a drag over the picture: the explicit settle must apply the screen avoidance, not leave the last direct
  // drag value over the game (the value the React memo produces can be unchanged and get diffed away).
  const releaseGrip = await evaluate(`(() => {
    const dock = document.querySelector('.downloadBallDock')
    const box = document.querySelector('.downloadBall').getBoundingClientRect()
    // A docked ball is half outside the viewport: grip the visible half, or the touch never reaches it.
    return { x: dock.classList.contains('left') ? Math.min(innerWidth - 2, box.right - 14) : Math.max(2, box.left + 14), y: (box.top + box.bottom) / 2 }
  })()`)
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: releaseGrip.x, y: releaseGrip.y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
  for (const y of [releaseGrip.y + 20, 300, 400]) {
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: releaseGrip.x, y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
    await sleep(40)
  }
  // Pause over the picture: the ball must stay under the finger instead of jumping to the letterbox while a render
  // re-applies the screen avoidance.
  await sleep(250)
  const heldOverPicture = await evaluate(`(() => {
    const dock = document.querySelector('.downloadBallDock')
    const ball = document.querySelector('.downloadBall').getBoundingClientRect()
    const screen = document.getElementById('display').getBoundingClientRect()
    const center = (ball.top + ball.bottom) / 2
    return { dragging: dock.hasAttribute('data-dragging'), docked: dock.classList.contains('docked'), center, finger: 400, inside: center > screen.top && center < screen.bottom, error: Math.abs(center - 400) }
  })()`)
  check('BALL-5a a drag into the picture keeps the ball under the finger', heldOverPicture.dragging && !heldOverPicture.docked && heldOverPicture.inside && heldOverPicture.error <= 6, heldOverPicture)
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(350)
  const releaseSettled = await evaluate(`(() => {
    const ball = document.querySelector('.downloadBall').getBoundingClientRect()
    const screen = document.getElementById('display').getBoundingClientRect()
    const center = (ball.top + ball.bottom) / 2
    return { center, screenTop: screen.top, screenBottom: screen.bottom, outside: center <= screen.top - 28 || center >= screen.bottom + 28 }
  })()`)
  check('BALL-5 releasing a drag over the emulator settles the ball outside the picture', releaseSettled.outside, releaseSettled)
  await evaluate(`document.getElementById('display')?.remove(); window.dispatchEvent(new Event('resize')); true`)
  await evaluate(`window.__queue.cancel('store:verify:ball').catch(() => {}); true`)
  await evaluate(`window.__queue.cancel('store:verify:ball2').catch(() => {}); true`)

  // Holding the ball when the last job disappears unmounts the element before its pointerup: the drag guard must not
  // stay armed, or the next ball never docks after two seconds.
  await evaluate(`window.__queue.start({ id: 'store:verify:unmount', url: ${JSON.stringify(fileBase + '/big.bin')}, label: '验证卸载中拖拽', kind: 'verify' }).catch(() => {}); true`)
  await waitFor(`!!document.querySelector('.downloadBall')`, 'the unmount-drag ball')
  await sleep(300)
  const unmountGrip = await evaluate(`(() => {
    const dock = document.querySelector('.downloadBallDock')
    const box = document.querySelector('.downloadBall').getBoundingClientRect()
    return { x: dock.classList.contains('left') ? Math.min(innerWidth - 2, box.right - 14) : Math.max(2, box.left + 14), y: (box.top + box.bottom) / 2 }
  })()`)
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: unmountGrip.x, y: unmountGrip.y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
  for (const dy of [12, 48]) {
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: unmountGrip.x, y: unmountGrip.y + dy, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
    await sleep(40)
  }
  await evaluate(`window.__queue.cancel('store:verify:unmount').catch(() => {}); true`)
  await waitFor(`!document.querySelector('.downloadBall')`, 'the held ball to unmount')
  // The element is gone, so this release cannot reach its handler: cancel it without synthesising a click on whatever
  // card now sits under the finger.
  await send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  await evaluate(`window.__queue.start({ id: 'store:verify:unmount-next', url: ${JSON.stringify(fileBase + '/big.bin')}, label: '验证卸载后新任务', kind: 'verify' }).catch(() => {}); true`)
  await waitFor(`!!document.querySelector('.downloadBall')`, 'the next ball')
  await sleep(2600)
  const nextDocked = await evaluate(`document.querySelector('.downloadBallDock')?.classList.contains('docked') === true`)
  check('BALL-7 a ball unmounted mid-drag does not keep the next ball out of the dock', nextDocked, { docked: nextDocked })
  await evaluate(`window.__queue.cancel('store:verify:unmount-next').catch(() => {}); true`)

  // A store game whose network bytes finished but whose library write never happened: after a refresh the center installs it.
  await evaluate(`window.__queue.start({
    id: 'store:verify:jar-a',
    url: ${JSON.stringify(fileBase + '/game-a.jar')},
    label: '验证游戏A',
    kind: 'j2me',
    installer: { type: 'j2me', id: 'verify-a', name: '验证游戏A' }
  }).catch(() => {}); true`)
  await openCenter()
  await waitFor(`window.__queue.list().some((job) => job.id === 'store:verify:jar-a' && job.status === 'ready')`, 'ready jar', 300)
  const jarARequests = requests.filter((request) => request.path === '/game-a.jar').length
  await send('Page.reload')
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, 'the app')
  await attachQueue()
  await openCenter()
  await waitFor(`!!document.querySelector('.downloadItem[data-status="ready"]')`, 'the ready row')
  await clickAction('入库')
  await waitFor(`window.LocalJars.list().then((list) => list.some((record) => record.file === '验证游戏A.jar'))`, 'the installed jar A', 300)
  check('RECOVER-1 a finished download installs after a refresh', true)
  check('RECOVER-1c installing did not request the file again', requests.filter((request) => request.path === '/game-a.jar').length === jarARequests, { before: jarARequests, after: requests.filter((request) => request.path === '/game-a.jar').length })
  let released = await dbCounts()
  for (let attempt = 0; attempt < 30 && released.jobs !== 0; attempt += 1) { await sleep(100); released = await dbCounts() }
  check('RECOVER-1b its chunks are released after the install', released.jobs === 0, released)
  await cleanupJars()

  // A direct-link SWF recovered after a refresh keeps its name, description and bytes.
  await clearFlash()
  await evaluate(`window.__queue.start({
    id: 'store:verify:swf',
    url: ${JSON.stringify(fileBase + '/sample.swf')},
    label: '验证 SWF',
    kind: 'flash',
    installer: { type: 'flash', name: '验证 SWF', sourceUrl: ${JSON.stringify(fileBase + '/sample.swf')}, description: '验证描述', artwork: new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }) }
  }).catch(() => {}); true`)
  await waitFor(`window.__queue.list().some((job) => job.id === 'store:verify:swf' && job.status === 'ready')`, 'ready swf', 300)
  await send('Page.reload')
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, 'the app')
  await attachQueue()
  await openCenter()
  await waitFor(`!!document.querySelector('.downloadItem[data-status="ready"]')`, 'the ready swf row')
  await clickAction('入库')
  await waitFor(`(async () => {
    const records = await new Promise((resolve) => {
        const request = indexedDB.open('flash-local')
        request.onsuccess = () => {
          const db = request.result
          if (!db.objectStoreNames.contains('games')) return resolve([])
          const tx = db.transaction('games', 'readonly')
          const all = tx.objectStore('games').getAll()
          tx.oncomplete = () => resolve(all.result)
          tx.onerror = () => resolve([])
        }
      request.onerror = () => resolve([])
    })
    return records.some((record) => record.name === '验证 SWF' && record.description === '验证描述' && record.sourceUrl === ${JSON.stringify(fileBase + '/sample.swf')} && record.artwork?.size === 4)
  })()`, 'the installed swf record', 300)
  check('RECOVER-3 a recovered direct-link SWF keeps its description and bytes', true)
  await clearFlash()

  // A store game interrupted mid-download: one continue button resumes and installs it.
  await evaluate(`window.__queue.start({
    id: 'store:verify:jar-b',
    url: ${JSON.stringify(fileBase + '/game-b.jar')},
    label: '验证游戏B',
    kind: 'j2me',
    installer: { type: 'j2me', id: 'verify-b', name: '验证游戏B' }
  }).catch(() => {}); true`)
  await waitFor(`window.__queue.list().some((job) => job.id === 'store:verify:jar-b' && job.loaded > 8000)`, 'some jar bytes', 300)
  const jarBeforeReload = await evaluate(`window.__queue.list().find((job) => job.id === 'store:verify:jar-b').loaded`)
  const jarBRequests = requests.length
  await send('Page.reload')
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, 'the app')
  await attachQueue()
  await openCenter()
  await waitFor(`!!document.querySelector('.downloadItem[data-status="interrupted"]')`, 'the interrupted jar', 300)
  await clickAction('继续')
  await waitFor(`window.LocalJars.list().then((list) => list.some((record) => record.file === '验证游戏B.jar'))`, 'the installed jar B', 400)
  const jarBResume = requests.slice(jarBRequests).find((request) => request.path === '/game-b.jar' && request.start > 0)
  check('RECOVER-2 continue resumes an interrupted store download and installs it', true, { jarBeforeReload })
  check('RECOVER-2b it asked for the missing range, not the whole file again', Boolean(jarBResume), { jarBeforeReload, start: jarBResume?.start })
  await cleanupJars()

  // Two interrupted jobs must both be reachable in the center.
  await evaluate(`window.__queue.start({ id: 'store:verify:a', url: ${JSON.stringify(fileBase + '/big.bin')}, label: '任务 A', kind: 'verify' }).catch(() => {}); window.__queue.start({ id: 'store:verify:b', url: ${JSON.stringify(fileBase + '/big.bin')}, label: '任务 B', kind: 'verify' }).catch(() => {}); true`)
  await waitFor(`window.__queue.list().some((job) => job.id === 'store:verify:a' && job.loaded > 50000)`, 'job A')
  await evaluate(`window.__queue.pause('store:verify:a'); true`)
  await waitFor(`window.__queue.list().some((job) => job.id === 'store:verify:b' && job.loaded > 50000)`, 'job B')
  await evaluate(`window.__queue.pause('store:verify:b'); true`)
  await openCenter()
  const rows = await evaluate(`document.querySelectorAll('.downloadCenter .downloadItem').length`)
  check('DOWN-6 the center lists every interrupted job', rows >= 2, { rows })
  await evaluate(`Promise.all(['store:verify:a', 'store:verify:b'].map((id) => window.__queue.cancel(id))).then(() => true)`)

  // The boot overlay still belongs to the virtual screen, not the stage.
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

  // The center's own height stays inside a turned layout viewport.
  await evaluate(`(() => {
    const host = document.createElement('div')
    host.id = 'verify-turned'
    host.style.cssText = 'position:fixed;left:0;top:0;width:390px;height:390px;transform:translateZ(0);overflow:hidden;z-index:9999'
    document.documentElement.style.setProperty('--viewport-height', '390px')
    const rows = Array.from({ length: 12 }, (_, index) => '<article class="downloadItem"><div class="downloadItemHead"><span class="downloadState">任务 ' + index + '</span></div><div class="downloadItemTrack"><span class="downloadItemFill" style="width:40%"></span></div></article>').join('')
    host.innerHTML = '<section class="downloadCenter" style="position:fixed;left:0;bottom:0;transform:none"><div class="downloadCenterHead"><strong>下载中心</strong></div><div class="downloadCenterList">' + rows + '</div></section>'
    document.body.append(host)
  })()`)
  await sleep(350)
  const turnedCenter = await evaluate(`(() => {
    const host = document.getElementById('verify-turned').getBoundingClientRect()
    const center = document.querySelector('#verify-turned .downloadCenter').getBoundingClientRect()
    return { viewport: { top: host.top, bottom: host.bottom, height: host.height }, center: { top: center.top, bottom: center.bottom, height: center.height } }
  })()`)
  check('BOOT-3 the download center stays inside the turned layout viewport', turnedCenter.center.top >= turnedCenter.viewport.top - 1 && turnedCenter.center.bottom <= turnedCenter.viewport.bottom + 1, turnedCenter)
  await evaluate(`document.getElementById('verify-stage')?.remove(); document.getElementById('verify-turned')?.remove(); true`)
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

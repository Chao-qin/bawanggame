/* Browser checks for shared game links, the app-download guide and package shortcuts.
 *
 *   pnpm build
 *   PORT=5177 pnpm --filter @xiaochao/server dev
 *   VERIFY_BASE_URL=http://127.0.0.1:5177/ pnpm verify:direct-links
 *
 * The 52java download is answered by CDP so the check does not depend on the external store. The direct-SWF path uses
 * the repository's real sample game, served by this script with CORS.
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readFileSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9372)
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:5177/'
const PROFILE = `/tmp/xiaochao-verify-direct-${process.pid}`
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function crc32(bytes) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** A stored-only, valid JAR with a MIDlet manifest (install needs only the ZIP and manifest). */
function makeJar(midletName) {
  const encoder = new TextEncoder()
  const manifest = encoder.encode(`Manifest-Version: 1.0\r\nMIDlet-Name: ${midletName}\r\nMIDlet-Vendor: Verify\r\nMIDlet-Version: 1.0\r\nMIDlet-1: ${midletName}, , VerifyMidlet\r\n\r\n`)
  const entries = [{ name: encoder.encode('META-INF/MANIFEST.MF'), data: manifest }, { name: encoder.encode('padding.bin'), data: new Uint8Array(64 * 1024) }]
  const locals = []
  const centrals = []
  let offset = 0
  for (const entry of entries) {
    const crc = crc32(entry.data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(entry.data.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(entry.name.length, 26)
    locals.push(local, entry.name, entry.data)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(entry.data.length, 20)
    central.writeUInt32LE(entry.data.length, 24)
    central.writeUInt16LE(entry.name.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, entry.name)
    offset += 30 + entry.name.length + entry.data.length
  }
  const centralSize = centrals.reduce((size, part) => size + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.from(Buffer.concat([...locals, ...centrals, end]))
}

const jar = makeJar('链接验证游戏')
const swf = readFileSync(fileURLToPath(new URL('../../games/flash/sample-game.swf', import.meta.url)))
const fileServer = createServer((req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Range, If-Range', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length, ETag, Accept-Ranges' }
  if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return }
  if (new URL(req.url, 'http://127.0.0.1').pathname !== '/sample.swf') { res.writeHead(404, cors).end(); return }
  res.writeHead(200, { ...cors, 'Content-Type': 'application/x-shockwave-flash', 'Content-Length': String(swf.length) })
  res.end(swf)
})
await new Promise((resolve) => fileServer.listen(0, '127.0.0.1', resolve))
const swfUrl = `http://127.0.0.1:${fileServer.address().port}/sample.swf`

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

rmSync(PROFILE, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--no-proxy-server', '--disable-gpu-sandbox', '--disable-dev-shm-usage',
  '--disable-gpu', '--use-gl=swiftshader', '--no-first-run', '--no-default-browser-check',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE}`, '--window-size=390,844', '--lang=zh-CN', 'about:blank',
], { stdio: 'ignore' })
const chromeExited = new Promise((resolve) => { chrome.once('close', resolve); chrome.once('error', resolve) })

async function waitForJson(path) {
  for (let i = 0; i < 100; i += 1) {
    try { return await (await fetch(`http://127.0.0.1:${CDP_PORT}${path}`)).json() } catch (_) { await sleep(100) }
  }
  throw new Error(`CDP endpoint ${path} did not answer`)
}

let ws
let nextId = 0
const pending = new Map()
const events = new Map()
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`timeout ${method}`)) }, 30_000)
    pending.set(id, { resolve, reject, timer })
    ws.send(JSON.stringify({ id, method, params }))
  })
}
const on = (method, handler) => events.set(method, handler)

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
  return result.result.value
}

async function waitFor(expression, ms = 15_000) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    if (await evaluate(expression).catch(() => false)) return true
    await sleep(150)
  }
  return false
}

async function navigate(hash) {
  await send('Page.navigate', { url: `${BASE_URL}#${hash}` })
  await sleep(700)
}

try {
  const list = await waitForJson('/json/list')
  const page = list.find((entry) => entry.type === 'page')
  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const waiter = pending.get(message.id)
      pending.delete(message.id)
      clearTimeout(waiter.timer)
      if (message.error) waiter.reject(new Error(message.error.message))
      else waiter.resolve(message.result)
      return
    }
    events.get(message.method)?.(message.params)
  }
  await send('Page.enable')
  await send('Runtime.enable')
  // A service worker would take the queue's requests around this target and out of CDP's Fetch interception.
  await send('Network.enable')
  await send('Network.setBypassServiceWorker', { bypass: true }).catch(() => {})
  await send('Fetch.enable', {
    patterns: [
      { urlPattern: '*__52java/download*', requestStage: 'Request' },
      { urlPattern: '*__52java/screenshot*', requestStage: 'Request' },
    ],
  })
  on('Fetch.requestPaused', async (params) => {
    try {
      if (params.request.url.includes('/__52java/screenshot')) {
        await send('Fetch.fulfillRequest', {
          requestId: params.requestId,
          responseCode: 404,
          responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }],
          body: '',
        })
        return
      }
      // Let the gate stay on screen long enough to be observed, like a real store download.
      await sleep(700)
      await send('Fetch.fulfillRequest', {
        requestId: params.requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: 'application/java-archive' },
          { name: 'Content-Length', value: String(jar.length) },
          { name: 'Access-Control-Allow-Origin', value: '*' },
          { name: 'Accept-Ranges', value: 'bytes' },
        ],
        body: jar.toString('base64'),
      })
    } catch (_) {}
  })

  // 1. The guide appears in the lobby, closes, and comes back on the next open.
  await navigate('/library/j2me')
  const guide = await waitFor("!!document.querySelector('.appGuideCard .appGuideCopy strong')", 8_000)
  const reason = guide ? await evaluate("document.querySelector('.appGuideCard .appGuideCopy strong').textContent") : ''
  check('app download guide appears in the lobby', guide && reason.length > 0, reason)
  const tabsBlocked = guide && await evaluate(`[...document.querySelectorAll('.tabs .tab')].some((tab) => { const rect = tab.getBoundingClientRect(); const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2); return Boolean(hit?.closest('.appGuide')) })`)
  check('the lobby guide leaves the tab bar reachable', guide && !tabsBlocked)
  await evaluate("document.querySelector('.appGuideCard .appGuideClose')?.click()")
  check('app download guide closes', await waitFor("!document.querySelector('.appGuideCard')", 2_000))
  await send('Page.reload', { ignoreCache: true })
  await sleep(1_000)
  check('app download guide appears again on the next open', await waitFor("!!document.querySelector('.appGuideCard')", 8_000))

  // 2. A shared 52java link on a device without the game downloads, installs and enters it.
  await navigate('/play/j2me/link-verify.jar?tab=j2me&name=%E9%93%BE%E6%8E%A5%E9%AA%8C%E8%AF%81%E6%B8%B8%E6%88%8F&src=store&id=12')
  check('store link shows the direct-play gate', await waitFor("!!document.querySelector('.directGate')", 3_000))
  const noPlayerYet = await evaluate("!document.querySelector('.runtimeToolbar') && !document.querySelector('.runtimeFrame') && !document.querySelector('ruffle-player')")
  check('direct link shows the gate before a player mounts', noPlayerYet)
  const installed = await waitFor("location.hash.includes('local=1') || !!document.querySelector('.runtimeToolbar')", 20_000)
  const hash = await evaluate('location.hash')
  const stored = await evaluate(`new Promise((resolve) => { const open = indexedDB.open('j2me-local', 2); open.onsuccess = () => { const db = open.result; const tx = db.transaction('jars', 'readonly'); const req = tx.objectStore('jars').getAll(); req.onsuccess = () => resolve((req.result || []).some((row) => String(row.sourceId) === '12')); req.onerror = () => resolve(false) }; open.onerror = () => resolve(false) })`)
  const storeDetail = installed ? hash : await evaluate("document.querySelector('.directGateError')?.textContent || document.querySelector('.directGatePhase')?.textContent || document.body.innerText.slice(0, 300)")
  check('store link installs the game and enters it', installed && stored, storeDetail)

  // 3. A direct SWF address installs the sample game and mounts the Flash player.
  await navigate(`/play/flash/external.swf?tab=flash&name=%E7%9B%B4%E9%93%BE%E9%AA%8C%E8%AF%81&src=swf&url=${encodeURIComponent(swfUrl)}`)
  const swfGate = await waitFor("!!document.querySelector('.directGate')", 3_000)
  const swfInstalled = await waitFor("location.hash.includes('local=1')", 20_000)
  const flashMounted = await waitFor("!!document.querySelector('.flashRuntimeView') && !!document.querySelector('ruffle-player')", 25_000)
  const flashDetail = flashMounted ? await evaluate('location.hash') : await evaluate("JSON.stringify({ view: !!document.querySelector('.flashRuntimeView'), ruffle: document.querySelectorAll('ruffle-player').length, failure: document.querySelector('.runtimeFailure')?.innerText || '', text: document.body.innerText.slice(0, 200) })")
  check('direct SWF link downloads, installs and mounts the player', swfInstalled && flashMounted, swfGate ? flashDetail : `${flashDetail} (download finished before the gate was sampled)`)

  // Hot start: the app host delivers a new game while one is running. The page's router must ask before leaving, so
  // the current game's save flush runs.
  await evaluate(`window.dispatchEvent(new CustomEvent('xiaochao:launch', { detail: { route: '/play/flash/fruit-madness.swf?tab=flash&name=Fruit%20Madness&src=bundled', at: Date.now() } }))`)
  const askedToLeave = await waitFor("!!document.querySelector('.exitConfirm')", 4_000)
  const exitText = askedToLeave ? await evaluate("document.querySelector('.exitConfirm')?.innerText || ''") : ''
  check('a hot launch asks before leaving the running game', askedToLeave && exitText.includes('退出当前游戏'), exitText)
  await evaluate(`[...document.querySelectorAll('.exitConfirm button')].find((node) => node.textContent.includes('继续游戏'))?.click()`)

  // The same launch while a settings sheet is open: the sheet is a back layer, so it closes first and the exit
  // question must still appear instead of the launch being swallowed.
  await evaluate(`document.querySelector('.runtimeToolbar button[aria-label="设置"]')?.click()`)
  const sheetOpen = await waitFor("!!document.querySelector('.runtimeSheetPanel') || !!document.querySelector('.adm-popup')", 3_000)
  await evaluate(`window.dispatchEvent(new CustomEvent('xiaochao:launch', { detail: { route: '/play/flash/fruit-madness.swf?tab=flash&name=Fruit%20Madness&src=bundled', at: Date.now() } }))`)
  const askedAfterSheet = await waitFor("!!document.querySelector('.exitConfirm')", 5_000)
  check('a hot launch closes an open sheet and still asks to leave', sheetOpen && askedAfterSheet)
  await evaluate(`[...document.querySelectorAll('.exitConfirm button')].find((node) => node.textContent.includes('继续游戏'))?.click()`)

  // A fresh open straight into a game: the compact guide appears there, and it must stay out of the keypad.
  await send('Page.navigate', { url: `${BASE_URL}#/play/flash/sample-game.swf?tab=flash&name=Star%20Catcher&src=bundled` })
  await sleep(400)
  await send('Page.reload', { ignoreCache: true })
  await sleep(1_000)
  const gamePill = await waitFor("!!document.querySelector('.appGuidePill')", 10_000)
  // The reported collision was the Flash portrait gamepad's x action key near the bottom of a 390x844 viewport.
  // A pill at the top cannot cover it; its buttons are the only interactive part.
  const compactSafe = gamePill && await evaluate(`(() => {
    const pill = document.querySelector('.appGuidePill')
    const rect = pill.getBoundingClientRect()
    const point = { x: 250, y: innerHeight - 61 }
    const hit = document.elementFromPoint(point.x, point.y)
    return {
      pointer: getComputedStyle(pill).pointerEvents,
      top: Math.round(rect.top),
      bottom: Math.round(rect.bottom),
      keyGuideHit: Boolean(hit?.closest('.appGuide')),
      buttons: [...pill.querySelectorAll('button')].map((button) => getComputedStyle(button).pointerEvents),
    }
  })()`)
  check('the in-game guide stays out of the keypad hit area', gamePill && compactSafe && compactSafe.pointer === 'none' && compactSafe.bottom < 200 && !compactSafe.keyGuideHit, JSON.stringify(compactSafe))

  // 4. A local-only link without bytes is explained, not handed to the runtime. Reload: this is a new open, so the
  // guide's once-per-open state starts again and the gate variant is exercised.
  await send('Page.navigate', { url: `${BASE_URL}#/play/j2me/missing.jar?tab=j2me&name=%E4%B8%A2%E5%A4%B1%E7%9A%84%E6%B8%B8%E6%88%8F&local=1` })
  await sleep(400)
  await send('Page.reload', { ignoreCache: true })
  await sleep(1_000)
  const explained = await waitFor("!!document.querySelector('.directGateError')", 5_000)
  const text = explained ? await evaluate("document.querySelector('.directGateError').textContent") : ''
  check('a link without a source shows an explanation', explained && text.includes('没有安装'), text)
  // The guide must still reach a page that opens straight into the gate (it is the compact variant there).
  const gateGuide = await waitFor("!!document.querySelector('.appGuidePill')", 9_000)
  const pillEvents = gateGuide ? await evaluate("getComputedStyle(document.querySelector('.appGuidePill')).pointerEvents") : ''
  check('the app guide also appears over the direct-play gate without intercepting it', gateGuide && pillEvents === 'none', pillEvents)
  const returned = await evaluate(`(async () => { const button = [...document.querySelectorAll('.directGate button')].find((node) => node.textContent.includes('返回大厅')); if (!button) return false; button.click(); await new Promise((resolve) => setTimeout(resolve, 500)); return location.hash.startsWith('#/library/') })()`)
  check('the failure page returns to the lobby', returned)

  // 5. A game menu offers the share action for a server game.
  await navigate('/library/j2me')
  const cardReady = await waitFor("!!document.querySelector('.pane:not([hidden]) button.card')", 8_000)
  const menuOpened = cardReady && await evaluate(`(async () => { const tile = document.querySelector('.pane:not([hidden]) button.card'); tile.click(); await new Promise((resolve) => setTimeout(resolve, 600)); return [...document.querySelectorAll('.optionSheet button')].some((node) => node.textContent.includes('复制链接')) })()`)
  check('game menu offers a copy-link action', menuOpened, cardReady ? '' : 'no library card')
} catch (error) {
  check('verification script completed', false, error.message)
} finally {
  try { await send('Browser.close') } catch (_) {}
  ws?.close()
  fileServer.close()
  await Promise.race([chromeExited, sleep(2000)])
}

const failed = results.filter((item) => !item.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) {
  console.error(failed.map((item) => `- ${item.name}: ${item.detail}`).join('\n'))
  process.exit(1)
}

/* Browser check for a downloaded Flash game's own save: Ruffle keys SharedObjects by the movie URL, so a local game
 * must not be played from a fresh blob: URL (its random id gave the game a new, empty save area on every launch).
 *
 *   VERIFY_BASE_URL=http://127.0.0.1:8080/ pnpm verify:flash-local-save
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:8080/'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9348)
const PROFILE = `/tmp/xiaochao-flash-local-save-${process.pid}`
const ID = 'verify-local-save'
// A 189-byte AVM1 movie: so = SharedObject.getLocal("SaveTest"); so.data.size = so.getSize(); so.flush().
// The second launch must read the first launch's object for getSize() to grow; rewriting a constant would not prove it.
const FIXTURE = 'RldTCL0AAAB4AAVfAAAPoAAADAEARBEAAAAAQwL///8/A5MAAACWBAAAc28AlgoAAFNhdmVUZXN0AJYFAAcBAAAAlg4AAFNoYXJlZE9iamVjdAAclgoAAGdldExvY2FsAFIdlgQAAHNvAByWBgAAZGF0YQBOlgYAAHNpemUAlgUABwAAAACWBAAAc28AHJYJAABnZXRTaXplAFJPlgUABwAAAACWBAAAc28AHJYHAABmbHVzaABSFwBAAAAA'
const TOUCH = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

fs.rmSync(PROFILE, { recursive: true, force: true })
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
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`timeout ${method}`)) }, 60_000)
    pending.set(id, { resolve, reject, timer })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'browser evaluation failed')
  return result.result.value
}

async function waitFor(expression, description, attempts = 300) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await evaluate(`!!(${expression})`)) return true
    await sleep(100)
  }
  throw new Error(`timeout waiting for ${description}`)
}

function check(id, ok, detail) {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`)
}

async function navigate(hash) {
  await send('Page.navigate', { url: new URL(hash, BASE_URL).toString() })
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, `the app at ${hash}`)
  await sleep(500)
}

const playRoute = `#/play/flash/${encodeURIComponent(ID)}?tab=flash&name=Save%20Test&local=1`

async function click(selector) {
  const clicked = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true })()`)
  if (!clicked) throw new Error(`missing ${selector}`)
}

async function playOnce() {
  await navigate(playRoute)
  await waitFor(`document.querySelector('ruffle-player') && !document.querySelector('.runtimeBoot')`, 'the local Flash player')
  await sleep(500)
  // Ruffle waits for a user gesture before it runs the first frame in a fresh page.
  const box = await evaluate(`(() => { const r = document.querySelector('ruffle-player').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 })
  await waitFor(`Object.keys(localStorage).some((key) => /\\/SaveTest$/.test(key))`, 'the game to write its shared object')
  await sleep(300)
}

async function exitToLibrary() {
  await evaluate(`window.__XIAOCHAO_NATIVE_BACK_REQUEST__?.(); true`)
  await waitFor(`!!document.querySelector('.exitConfirm')`, 'the exit confirmation')
  await evaluate(`document.querySelector('.exitConfirm .optionDanger')?.click(); true`)
  await waitFor(`location.hash.startsWith('#/library/flash')`, 'the Flash library')
  await sleep(800)
}

async function saveArea() {
  return evaluate(`(() => {
    const host = location.hostname
    return Object.keys(localStorage).filter((key) => key.includes('SaveTest')).map((key) => ({ key, host, value: localStorage.getItem(key) }))
  })()`)
}

async function openSettingsAndSave() {
  if (await evaluate(`document.querySelector('.runtimeToolbar')?.classList.contains('runtimeToolbarCollapsed')`)) {
    await click('.runtimeToolbarToggle')
    await sleep(400)
  }
  await click('.runtimeToolbar [aria-label="设置"]')
  await waitFor(`document.querySelector('.runtimeSheet')?.getBoundingClientRect().height > 0`, 'the settings sheet')
  await evaluate(`[...document.querySelectorAll('.adm-tabs-tab')].find((el) => el.textContent.trim() === '存档')?.click(); true`)
  await sleep(500)
  await click('.emulatorSaveNew button')
  await waitFor(`document.querySelector('.emulatorSavesNotice')?.textContent.includes('已保存') || document.querySelectorAll('.emulatorSaveRow').length > 0`, 'the emulator save slot', 150)
  return evaluate(`new Promise((resolve, reject) => {
    const request = indexedDB.open('xiaochao.flash-saves')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const all = request.result.transaction('slots').objectStore('slots').getAll()
      all.onerror = () => reject(all.error)
      all.onsuccess = () => resolve(all.result.map((slot) => ({ name: slot.name, entries: Object.keys(slot.entries || {}) })))
    }
  })`)
}

try {
  let tabs
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try { tabs = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json(); if (tabs.length) break } catch {}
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
    message.error ? entry.reject(new Error(JSON.stringify(message.error))) : entry.resolve(message.result)
  }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', TOUCH)
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })

  await navigate('#/library/flash')
  await evaluate(`new Promise((resolve, reject) => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(FIXTURE)}), (c) => c.charCodeAt(0))
    const request = indexedDB.open('flash-local', 1)
    request.onupgradeneeded = () => { const store = request.result.createObjectStore('games', { keyPath: 'id' }); store.createIndex('dedupeKey', 'dedupeKey', { unique: true }) }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('games', 'readwrite')
      tx.objectStore('games').put({ id: ${JSON.stringify(ID)}, dedupeKey: 'fixture:local-save', name: 'Save Test', description: '', source: 'file', sourceUrl: '', data: new Blob([bytes], { type: 'application/x-shockwave-flash' }), size: bytes.length, addedAt: Date.now() })
      tx.oncomplete = () => { db.close(); resolve(true) }
      tx.onabort = () => { db.close(); reject(tx.error) }
    }
  })`)

  // The library heading no longer has a 刷新 button: announce the fixture the same way an import does, then wait
  // for the mounted library to pick it up.
  await evaluate(`window.dispatchEvent(new CustomEvent('xiaochao:local-change')); true`)
  await waitFor(`[...document.querySelectorAll('.pane:not([hidden]) .card')].some((card) => card.textContent.includes('Save Test'))`, 'the injected Save Test card')
  await evaluate(`localStorage.setItem('/' + location.origin + '/8a3c1c0c-2a95-4d26-95c3-45d69d61e4cb/DeadSave', 'dead'); true`)
  await playOnce()
  const host = new URL(BASE_URL).hostname
  const stableKey = `${host}/local-flash-${ID}.swf/SaveTest`
  const first = await saveArea()
  check('LOCAL-SAVE-1 a downloaded game writes its save under a stable movie name',
    first.length === 1 && first[0].key === stableKey && !first[0].key.includes('blob:') && !first[0].key.startsWith('/http'),
    first.map((entry) => entry.key))
  const dead = await evaluate(`localStorage.getItem('/' + location.origin + '/8a3c1c0c-2a95-4d26-95c3-45d69d61e4cb/DeadSave')`)
  check('LOCAL-SAVE-4 the unreachable blob-era save keys are cleared', dead === null, dead)

  const slots = await openSettingsAndSave()
  const saved = slots.find((slot) => slot.name === '存档') || slots[0]
  check('LOCAL-SAVE-2 the emulator save slot reads the downloaded game’s save area',
    Boolean(saved && saved.entries.includes(stableKey)), saved)

  const value = first[0]?.value
  await navigate('#/library/flash')
  await playOnce()
  const second = await saveArea()
  check('LOCAL-SAVE-3 re-entering the game keeps the same save area and reads its data',
    second.length === 1 && second[0].key === stableKey && second[0].value !== value,
    second.map((entry) => entry.key))

  await exitToLibrary()
  await waitFor(`[...document.querySelectorAll('.pane:not([hidden]) .card')].some((card) => card.textContent.includes('Save Test'))`, 'the installed game card')
  await evaluate(`[...document.querySelectorAll('.pane:not([hidden]) .card')].find((card) => card.textContent.includes('Save Test'))?.click(); true`)
  await waitFor(`[...document.querySelectorAll('.optionBody button')].some((button) => button.textContent.trim().includes('卸载'))`, 'the uninstall action')
  await evaluate(`[...document.querySelectorAll('.optionBody button')].find((button) => button.textContent.trim().includes('卸载'))?.click(); true`)
  await waitFor(`!!document.querySelector('.adm-dialog')`, 'the uninstall confirmation')
  await evaluate(`[...document.querySelectorAll('.adm-dialog button')].find((button) => button.textContent.trim().includes('卸载'))?.click(); true`)
  await waitFor(`localStorage.getItem(${JSON.stringify(stableKey)}) === null`, 'the save area to be removed on uninstall')
  const afterUninstall = await evaluate(`new Promise((resolve, reject) => {
    const request = indexedDB.open('xiaochao.flash-saves')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const all = request.result.transaction('slots').objectStore('slots').getAll()
      all.onerror = () => reject(all.error)
      all.onsuccess = () => resolve(all.result.filter((slot) => slot.game === 'flash:${ID}').length)
    }
  })`)
  check('LOCAL-SAVE-5 uninstall removes the game save area and its emulator slots', afterUninstall === 0, afterUninstall)

  if (results.some((result) => !result.ok)) throw new Error('flash local save checks failed')
  console.log(`ALL PASS (${results.length})`)
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGKILL')
  await Promise.race([chromeExited, sleep(3000)])
  fs.rmSync(PROFILE, { recursive: true, force: true })
}

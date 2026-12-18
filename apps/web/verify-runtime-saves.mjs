/* Browser checks for the emulator save slots and the local-game backup (see
 * docs/superpowers/specs/2026-12-13-runtime-saves-and-local-games-backup.md).
 *
 * Flash always runs; the classic runtimes need fixtures:
 *   VERIFY_J2ME_FILE=三国赵云传之初出茅庐-2.jar VERIFY_MRP_FILE=1000_240320_gld.mrp \
 *   VERIFY_BASE_URL=http://127.0.0.1:8080/ pnpm verify:runtime-saves
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9346)
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:8080/'
const J2ME_FILE = process.env.VERIFY_J2ME_FILE || ''
const MRP_FILE = process.env.VERIFY_MRP_FILE || ''
const SHOTS = process.env.VERIFY_SCREENSHOTS || ''
const PROFILE = `/tmp/xiaochao-runtime-saves-${process.pid}`
const DOWNLOADS = `/tmp/xiaochao-runtime-saves-dl-${process.pid}`
const TOUCH = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
fs.rmSync(PROFILE, { recursive: true, force: true })
fs.rmSync(DOWNLOADS, { recursive: true, force: true })
fs.mkdirSync(DOWNLOADS, { recursive: true })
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

async function waitFor(expression, description, attempts = 200) {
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

async function shot(name) {
  if (!SHOTS) return
  fs.mkdirSync(SHOTS, { recursive: true })
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(data, 'base64'))
}

async function navigate(hash) {
  await send('Page.navigate', { url: new URL(hash, BASE_URL).toString() })
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, `the app at ${hash}`)
  await sleep(500)
}

const FRAME = `document.querySelector('iframe.runtimeFrame')?.contentWindow`
const VISIBLE_LIBRARY = `[...document.querySelectorAll('.library')].find((el) => el.getClientRects().length)`

async function clickIn(frame, selector) {
  const target = frame ? `${frame}.document` : 'document'
  return evaluate(`(() => { const el = (${target}).querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true })()`)
}

async function clickTextIn(frame, text) {
  const target = frame ? `${frame}.document` : 'document'
  return evaluate(`(() => { const el = [...(${target}).querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(text)}); if (!el) return false; el.click(); return true })()`)
}

async function openSettings(frame = '') {
  const target = frame ? `${frame}.document` : 'document'
  const collapsed = await evaluate(`(() => { const t = (${target}).querySelector('.runtimeToolbar'); return Boolean(t && t.classList.contains('runtimeToolbarCollapsed')) })()`)
  if (collapsed) { await clickIn(frame, '.runtimeToolbarToggle'); await sleep(400) }
  await clickIn(frame, '.runtimeToolbar [aria-label="设置"]')
  await waitFor(`(${target}).querySelector('.runtimeSheet')?.getBoundingClientRect().height > 0`, 'the settings sheet')
  await sleep(500)
}

async function openSavesTab(frame = '') {
  const target = frame ? `${frame}.document` : 'document'
  await evaluate(`[...(${target}).querySelectorAll('.adm-tabs-tab')].find((el) => el.textContent.trim() === '存档')?.click(); true`)
  await sleep(500)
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
    if (message.error) entry.reject(new Error(JSON.stringify(message.error)))
    else entry.resolve(message.result)
  }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('DOM.enable')
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DOWNLOADS })
  await send('Emulation.setDeviceMetricsOverride', TOUCH)
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await navigate('')

  // ---- Flash: one emulator slot round trip ----
  const key = `${new URL(BASE_URL).hostname}/flash/sample-game.swf/test`
  await evaluate(`localStorage.setItem(${JSON.stringify(key)}, 'OLD'); true`)
  await navigate('#/play/flash/sample-game.swf')
  await waitFor(`document.querySelector('ruffle-player') && !document.querySelector('.runtimeBoot')`, 'the Flash game', 400)
  await sleep(400)
  await openSettings()
  await openSavesTab()
  await clickTextIn('', '保存')
  await sleep(800)
  const flashSaved = await evaluate(`({ rows: document.querySelectorAll('.emulatorSaveRow').length, status: document.querySelector('.emulatorSavesNotice')?.textContent || '' })`)
  check('SAVE-1 Flash saves the Ruffle save area into a slot', flashSaved.rows >= 1 && /已保存/.test(flashSaved.status), flashSaved)
  await evaluate(`localStorage.setItem(${JSON.stringify(key)}, 'CHANGED'); true`)
  await clickTextIn('', '读取')
  await sleep(2500)
  const flashLoaded = await evaluate(`({ value: localStorage.getItem(${JSON.stringify(key)}), boot: Boolean(document.querySelector('.runtimeBoot')) })`)
  check('SAVE-2 Flash restores the area and restarts the movie', flashLoaded.value === 'OLD', flashLoaded)
  await shot('flash-save')
  await waitFor(`document.querySelector('ruffle-player') && !document.querySelector('.runtimeBoot')`, 'the remounted Flash game', 400)
  await sleep(500)
  await openSettings()
  await openSavesTab()
  const reusable = await evaluate(`(() => { const button = document.querySelector('.emulatorSaveNew button'); return button ? !button.disabled : false })()`)
  check('SAVE-2B the Flash save panel is usable again after a load', reusable === true)

  // ---- Local game backup: export, clear, import ----
  await navigate('')
  await evaluate(`(async () => {
    const bytes = await (await fetch('/flash/sample-game.swf')).arrayBuffer()
    const data = new Blob([bytes], { type: 'application/x-shockwave-flash' })
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('flash-local', 1); r.onupgradeneeded = () => { const s = r.result.createObjectStore('games', { keyPath: 'id' }); s.createIndex('dedupeKey', 'dedupeKey', { unique: true }) }; r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
    await new Promise((resolve, reject) => { const tx = db.transaction('games', 'readwrite'); tx.objectStore('games').put({ id: 'verify-id', dedupeKey: 'sha256:verify', source: 'file', sourceUrl: '', name: 'Verify Game', description: '', data, artwork: null, size: data.size, addedAt: Date.now(), updatedAt: Date.now() }); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error) })
    db.close(); return true
  })()`)
  await navigate('#/library/flash')
  await waitFor(`(${VISIBLE_LIBRARY}) && [...(${VISIBLE_LIBRARY}).querySelectorAll('.cardName')].some((el) => el.textContent.trim() === 'Verify Game')`, 'the seeded local game', 300)
  await evaluate(`[...(${VISIBLE_LIBRARY}).querySelectorAll('button')].find((b) => b.textContent.trim() === '备份')?.click(); true`)
  let downloaded = []
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const files = fs.readdirSync(DOWNLOADS)
    if (files.length && files.every((name) => !name.endsWith('.crdownload'))) { downloaded = files; break }
    await sleep(100)
  }
  if (!downloaded.length) downloaded = fs.readdirSync(DOWNLOADS)
  check('BACKUP-1 the library exports the installed games as one file', downloaded.length === 1, downloaded)
  if (downloaded.length) {
    let backup = null
    try { backup = JSON.parse(fs.readFileSync(`${DOWNLOADS}/${downloaded[0]}`, 'utf8')) } catch {}
    check('BACKUP-2 the file names its format, kind and games', Boolean(backup) && backup.format === 'xiaochao.local-games' && backup.kind === 'flash' && backup.games.some((game) => game.name === 'Verify Game'), backup ? { format: backup.format, kind: backup.kind, games: backup.games.map((game) => game.name) } : { file: downloaded[0] })
    if (backup) {
      await evaluate(`new Promise((resolve) => { const r = indexedDB.open('flash-local', 1); r.onsuccess = () => { const db = r.result; const tx = db.transaction('games', 'readwrite'); tx.objectStore('games').clear(); tx.oncomplete = () => { db.close(); resolve(true) } } })`)
      await send('Page.reload')
      await waitFor(`document.getElementById('root')?.childElementCount > 0`, 'the app after reload')
      await sleep(700)
      const gone = await evaluate(`[...(${VISIBLE_LIBRARY}).querySelectorAll('.cardName')].some((el) => el.textContent.trim() === 'Verify Game')`)
      check('BACKUP-3 clearing the storage removes the game (the reinstall case)', gone === false)
      const { root } = await send('DOM.getDocument', { depth: -1 })
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[data-library="flash"]' })
      await send('DOM.setFileInputFiles', { files: [`${DOWNLOADS}/${downloaded[0]}`], nodeId })
      const restored = await waitFor(`(${VISIBLE_LIBRARY}) && [...(${VISIBLE_LIBRARY}).querySelectorAll('.cardName')].some((el) => el.textContent.trim() === 'Verify Game')`, 'the restored game', 300).catch(() => false)
      check('BACKUP-4 the same file restores the game through 添加', restored === true)
      await evaluate(`new Promise((resolve) => { const r = indexedDB.open('flash-local', 1); r.onsuccess = () => { const db = r.result; const tx = db.transaction('games', 'readwrite'); tx.objectStore('games').delete('verify-id'); tx.oncomplete = () => { db.close(); resolve(true) } } })`)
    }
  }

  // ---- J2ME: the existing save slots through the unified tab (optional fixture) ----
  if (J2ME_FILE) {
    await navigate(`#/play/j2me/${encodeURIComponent(J2ME_FILE)}`)
    await waitFor(`${FRAME}?.Saves`, 'the Java runtime', 600)
    const before = await evaluate(`(${FRAME}).Saves.list().then((slots) => slots.length)`)
    await openSettings(FRAME)
    await openSavesTab(FRAME)
    await clickTextIn(FRAME, '保存')
    await sleep(1200)
    const after = await evaluate(`(${FRAME}).Saves.list().then((slots) => slots.length)`)
    check('SAVE-3 Java saves its record stores and card files as a slot', after === before + 1, { before, after })
    await clickTextIn(FRAME, '读取')
    await sleep(1200)
    await waitFor(`${FRAME}?.Saves && (${FRAME}).Saves.pending() === null`, 'the Java restore to apply', 800)
    const applied = await evaluate(`(${FRAME}).Saves.list().then((slots) => slots.length)`)
    check('SAVE-4 Java applies the slot at the next start (and backs up the current one)', applied === after + 1, { applied })
    await shot('java-save')
    await evaluate(`(${FRAME}).__XIAOCHAO_REQUEST_EXIT?.()`)
    const left = await waitFor(`location.hash.startsWith('#/library') || document.querySelector('.appShell:not([hidden])')`, 'the lobby', 400).catch(() => false)
    check('EXIT-1 a Java game\'s own exit leaves at once, with no confirmation', left && !(await evaluate(`Boolean((${FRAME})?.document?.querySelector('.exitConfirm'))`)), { left })
    await navigate(`#/play/j2me/${encodeURIComponent(J2ME_FILE)}`)
    await waitFor(`${FRAME}?.Saves`, 'the Java runtime again', 600)
    await evaluate(`(${FRAME}).fs.create('/MemoryCard/verify-exit.txt', new Blob(['Z'])); true`)
    await evaluate(`(${FRAME}).__XIAOCHAO_REQUEST_EXIT?.()`)
    const leftAfterFlush = await waitFor(`location.hash.startsWith('#/library') || document.querySelector('.appShell:not([hidden])')`, 'the lobby after the Java flush', 400).catch(() => false)
    await navigate(`#/play/j2me/${encodeURIComponent(J2ME_FILE)}`)
    await waitFor(`${FRAME}?.Saves`, 'the Java runtime after the flush', 600)
    const flushed = await evaluate(`(() => { try { return (${FRAME}).fs.exists('/MemoryCard/verify-exit.txt') } catch { return false } })()`)
    check('SAVE-8 a Java game flushes its card files when it exits itself', leftAfterFlush && flushed === true, { leftAfterFlush, flushed })
  } else {
    console.log('SKIP SAVE-3/4/8: set VERIFY_J2ME_FILE to a catalog JAR')
  }

  // ---- MRP: the virtual file system slot and its automatic backup (optional fixture) ----
  if (MRP_FILE) {
    await navigate(`#/play/maopao/${encodeURIComponent(MRP_FILE)}`)
    await waitFor(`${FRAME}?.MrpSaves`, 'the MRP runtime', 800)
    // An empty snapshot (a directory, no files yet) must not latch the automatic backup off.
    const autoBefore = await evaluate(`(${FRAME}).MrpSaves.list().then((rows) => rows.find((slot) => slot.auto)?.at || 0)`)
    await evaluate(`(${FRAME}).FS.mkdir('/mythroad/verify-empty'); true`)
    await sleep(2200)
    await evaluate(`(${FRAME}).FS.writeFile('/mythroad/after-empty.txt', new TextEncoder().encode('S')); true`)
    await sleep(3000)
    const autoAfter = await evaluate(`(${FRAME}).MrpSaves.list().then((rows) => rows.find((slot) => slot.auto)?.at || 0)`)
    check('SAVE-5A an empty snapshot does not switch the automatic backup off', autoAfter > autoBefore, { autoBefore, autoAfter })
    await evaluate(`(${FRAME}).FS.writeFile('/mythroad/verify.txt', new TextEncoder().encode('A')); true`)
    await sleep(2500)
    await openSettings(FRAME)
    await openSavesTab(FRAME)
    await clickTextIn(FRAME, '保存')
    await sleep(1500)
    const slots = await evaluate(`(${FRAME}).MrpSaves.list().then((rows) => rows.map((slot) => ({ name: slot.name, size: slot.size })))`)
    check('SAVE-5 MRP saves its virtual file system, and keeps an automatic backup', slots.some((slot) => !/自动备份/.test(slot.name)) && slots.some((slot) => /自动备份/.test(slot.name)), slots)
    await evaluate(`(${FRAME}).FS.unlink('/mythroad/verify.txt'); true`)
    await sleep(300)
    await evaluate(`(() => { const w = ${FRAME}; const rows = [...w.document.querySelectorAll('.emulatorSaveRow')]; rows.find((row) => !/自动备份/.test(row.textContent))?.querySelector('.emulatorSaveActions button')?.click(); return true })()`)
    await waitFor(`(() => { const w = ${FRAME}; try { return new TextDecoder().decode(w.FS.readFile('/mythroad/verify.txt')) === 'A' } catch { return false } })()`, 'the MRP file to come back', 800)
    check('SAVE-6 MRP restores the slot before the game starts', true)
    await shot('mrp-save')
    await evaluate(`(${FRAME}).FS.writeFile('/mythroad/auto-verify.txt', new TextEncoder().encode('B')); true`)
    await sleep(2500)
    await navigate('')
    await navigate(`#/play/maopao/${encodeURIComponent(MRP_FILE)}`)
    await waitFor(`${FRAME}?.MrpSaves`, 'the MRP runtime again', 800)
    const auto = await waitFor(`(() => { const w = ${FRAME}; try { return new TextDecoder().decode(w.FS.readFile('/mythroad/auto-verify.txt')) === 'B' } catch { return false } })()`, 'the automatic backup', 800).catch(() => false)
    check('SAVE-7 MRP keeps progress without a slot: the automatic backup restores the file', auto === true)
    // Leaving immediately after a write must flush before the frame is removed.
    await evaluate(`(${FRAME}).FS.writeFile('/mythroad/exit-verify.txt', new TextEncoder().encode('E')); true`)
    await evaluate(`(${FRAME}).__XIAOCHAO_REQUEST_EXIT?.()`)
    const leftAfterFlush = await waitFor(`location.hash.startsWith('#/library') || document.querySelector('.appShell:not([hidden])')`, 'the lobby after the MRP flush', 400).catch(() => false)
    await navigate(`#/play/maopao/${encodeURIComponent(MRP_FILE)}`)
    await waitFor(`${FRAME}?.MrpSaves`, 'the MRP runtime after the flush', 800)
    const flushed = await waitFor(`(() => { const w = ${FRAME}; try { return new TextDecoder().decode(w.FS.readFile('/mythroad/exit-verify.txt')) === 'E' } catch { return false } })()`, 'the flushed MRP file', 800).catch(() => false)
    check('SAVE-9 MRP flushes its automatic backup when the game exits itself', leftAfterFlush && flushed === true, { leftAfterFlush, flushed })
    await evaluate(`(${FRAME}).__XIAOCHAO_REQUEST_EXIT?.()`)
    const mrpLeft = await waitFor(`location.hash.startsWith('#/library') || document.querySelector('.appShell:not([hidden])')`, 'the lobby after MRP', 400).catch(() => false)
    check('EXIT-2 a Maopao game\'s own exit leaves at once, with no confirmation', mrpLeft && !(await evaluate(`Boolean((${FRAME})?.document?.querySelector('.exitConfirm'))`)), { mrpLeft })
  } else {
    console.log('SKIP SAVE-5/6: set VERIFY_MRP_FILE to a catalog MRP')
  }
} catch (error) {
  console.error(error)
  results.push({ id: 'crash', ok: false })
} finally {
  try { ws?.close() } catch {}
  try { chrome.kill('SIGKILL') } catch {}
  await Promise.race([chromeExited, sleep(2000)])
  fs.rmSync(PROFILE, { recursive: true, force: true })
  fs.rmSync(DOWNLOADS, { recursive: true, force: true })
}

const failed = results.filter((result) => !result.ok)
console.log(failed.length ? `${failed.length} check(s) failed` : 'all checks passed')
process.exit(failed.length ? 1 : 0)

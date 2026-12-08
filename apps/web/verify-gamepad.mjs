/* Browser checks for the two-thumb gamepad (docs/superpowers/specs/2026-12-08-gamepad-v2-design.md).
 *
 * Needs a running app and a staged Flash game, like verify.mjs:
 *   VERIFY_BASE_URL=http://127.0.0.1:8080/ pnpm verify:gamepad
 * VERIFY_SCREENSHOTS=/tmp/gamepad-shots writes one PNG per orientation.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { getLayout } from './src/keyboard/layouts.js'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9357)
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:8080/'
const PROFILE = `/tmp/xiaochao-gamepad-${process.pid}`
const SHOTS = process.env.VERIFY_SCREENSHOTS || ''
const PORTRAIT = getLayout('flash-six-portrait')
const LANDSCAPE = getLayout('flash-six-landscape')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
fs.rmSync(PROFILE, { recursive: true, force: true })

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--no-proxy-server', '--disable-gpu-sandbox', '--disable-dev-shm-usage',
  '--disable-gpu', '--use-gl=swiftshader', '--no-first-run', '--no-default-browser-check',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${PROFILE}`, '--window-size=390,844', '--lang=zh-CN', 'about:blank',
], { stdio: 'ignore' })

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
    }, 40_000)
    pending.set(id, { resolve, reject, timer })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'browser evaluation failed')
  return result.result.value
}

async function waitFor(expression, description, attempts = 250) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await evaluate(`!!(${expression})`)) return
    await sleep(100)
  }
  throw new Error(`timeout waiting for ${description}`)
}

async function shot(name) {
  if (!SHOTS) return
  fs.mkdirSync(SHOTS, { recursive: true })
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(data, 'base64'))
}

function check(id, ok, detail) {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`)
}

async function viewport(width, height) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await sleep(700)
}

// A key's centre on screen, from the layout and the piece's canvas box. KeyboardCanvas scales both axes uniformly
// and centres the design box, so the point is the same arithmetic it uses.
const bounds = (layout, group) => {
  const keys = layout.keys.filter((key) => key.group === group)
  const left = Math.min(...keys.map(({ x }) => x))
  const top = Math.min(...keys.map(({ y }) => y))
  return {
    left, top,
    width: Math.max(...keys.map(({ x, width }) => x + width)) - left,
    height: Math.max(...keys.map(({ y, height }) => y + height)) - top,
  }
}

const pieceLayout = (piece, orientation) => (orientation === 'portrait' ? PORTRAIT : LANDSCAPE)
const pieceGroup = (piece) => (piece.endsWith('nav') ? 'nav' : 'actions')
const pieceOrientation = (piece) => (piece.startsWith('portrait') ? 'portrait' : 'landscape')

async function hostOf(piece) {
  return evaluate(`(() => {
    const node = document.querySelector('.keypadFloat[data-keypad-piece="${piece}"] .keyboardCanvas')
    if (!node) return null
    const rect = node.getBoundingClientRect()
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  })()`)
}

function screenPoint(layout, group, keyId, host, part = 'center') {
  const keys = layout.keys.filter((key) => key.group === group)
  const box = bounds(layout, group)
  const key = keys.find((item) => item.id === keyId)
  const scale = Math.min(host.width / box.width, host.height / box.height)
  const offsetX = host.left + (host.width - box.width * scale) / 2
  const offsetY = host.top + (host.height - box.height * scale) / 2
  if (key.shape === 'wheel') {
    const [fractionX, fractionY] = part === 'left' ? [0.17, 0.5] : part === 'up' ? [0.5, 0.17] : [0.5, 0.5]
    return { x: offsetX + (key.x - box.left + key.width * fractionX) * scale, y: offsetY + (key.y - box.top + key.height * fractionY) * scale }
  }
  return { x: offsetX + (key.x - box.left + key.width / 2) * scale, y: offsetY + (key.y - box.top + key.height / 2) * scale }
}

async function pointAt(piece, keyId, part = 'center') {
  const orientation = pieceOrientation(piece)
  const host = await hostOf(piece)
  return screenPoint(pieceLayout(piece, orientation), pieceGroup(piece), keyId, host, part)
}

async function tap(point, touchId = 1) {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: touchId, radiusX: 1, radiusY: 1, force: 1 }] })
  await sleep(70)
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(80)
}

const lastPair = () => evaluate('window.__gamepadKeys.splice(-2)')

try {
  let tabs
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      tabs = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()
      if (tabs.length) break
    } catch {}
    await sleep(100)
  }
  ws = new WebSocket(tabs[0].webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })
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
  await viewport(390, 844)

  await send('Page.navigate', { url: BASE_URL })
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, 'the app')
  await sleep(1200)
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ style: 'gamepad-6', visible: true, placement: 'auto' })); window.dispatchEvent(new CustomEvent('xiaochao:keypadprefs')); true`)
  await evaluate(`location.hash = '#/play/flash/sample-game.swf?name=Star%20Catcher'; true`)
  await waitFor(`document.querySelector('ruffle-player')`, 'the Flash player')
  await sleep(2200)
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ style: 'gamepad-6', visible: true, placement: 'auto' })); window.dispatchEvent(new CustomEvent('xiaochao:keypadprefs')); true`)
  await waitFor(`document.querySelectorAll('.keypadFloat').length === 2`, 'two floating gamepad pieces')
  await sleep(700)
  // The original A/B gamepad is still in the catalog and still docks by default.
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ style: 'gamepad', visible: true, placement: 'auto' })); window.dispatchEvent(new CustomEvent('xiaochao:keypadprefs')); true`)
  await waitFor(`document.querySelector('.flashKeypadFull .keyboardCanvas')?.dataset.keyCount === '3'`, 'the original gamepad')
  await sleep(500)
  const original = await evaluate(`({ full: document.querySelectorAll('.flashKeypadFull').length, floats: document.querySelectorAll('.keypadFloat').length, keys: document.querySelector('.flashKeypadFull .keyboardCanvas')?.dataset.keyCount })`)
  check('GP-0 the original A/B gamepad is still available and docked', original.full === 1 && original.floats === 0 && original.keys === '3', original)
  // The four-key version keeps the wheel and the A/B/X/Y diamond.
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ style: 'gamepad-4', visible: true, placement: 'auto' })); window.dispatchEvent(new CustomEvent('xiaochao:keypadprefs')); true`)
  await waitFor(`document.querySelectorAll('.keypadFloat').length === 2 && document.querySelector('.keypadFloat[data-keypad-piece="portrait:actions"] .keyboardCanvas')?.dataset.keyCount === '4'`, 'the four-key gamepad')
  await sleep(600)
  const four = await evaluate(`({ pieces: document.querySelectorAll('.keypadFloat').length, keys: document.querySelector('.keypadFloat[data-keypad-piece="portrait:actions"] .keyboardCanvas')?.dataset.keyCount })`)
  check('GP-0B the four-key gamepad floats with four action keys', four.pieces === 2 && four.keys === '4', four)
  // The six-key version adds start and select.
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ style: 'gamepad-6', visible: true, placement: 'auto' })); window.dispatchEvent(new CustomEvent('xiaochao:keypadprefs')); true`)
  await waitFor(`document.querySelectorAll('.keypadFloat').length === 2 && document.querySelector('.keypadFloat[data-keypad-piece="portrait:actions"] .keyboardCanvas')?.dataset.keyCount === '6'`, 'the six-key gamepad')
  await sleep(600)
  const six = await evaluate(`({ pieces: document.querySelectorAll('.keypadFloat').length, keys: document.querySelector('.keypadFloat[data-keypad-piece="portrait:actions"] .keyboardCanvas')?.dataset.keyCount })`)
  check('GP-0C the six-key gamepad floats with six action keys', six.pieces === 2 && six.keys === '6', six)
  // One thumb piece can be scaled without changing the other.
  const widths = () => evaluate(`(() => {
    const read = (piece) => document.querySelector('.keypadFloat[data-keypad-piece="' + piece + '"]')?.getBoundingClientRect().width ?? 0
    return { nav: read('portrait:nav'), actions: read('portrait:actions') }
  })()`)
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ style: 'gamepad-6', visible: true, placement: 'auto', scales: { 'portrait:nav': 1.3 } })); window.dispatchEvent(new CustomEvent('xiaochao:keypadprefs')); true`)
  await waitFor(`(document.querySelector('.keypadFloat[data-keypad-piece="portrait:nav"]')?.getBoundingClientRect().width ?? 0) > (document.querySelector('.keypadFloat[data-keypad-piece="portrait:actions"]')?.getBoundingClientRect().width ?? 0) + 20`, 'the nav piece to scale alone')
  const scaled = await widths()
  check('GP-0D one thumb piece scales alone', scaled.nav > scaled.actions + 20, scaled)
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ style: 'gamepad-6', visible: true, placement: 'auto' })); window.dispatchEvent(new CustomEvent('xiaochao:keypadprefs')); true`)
  await waitFor(`Math.abs((document.querySelector('.keypadFloat[data-keypad-piece="portrait:nav"]')?.getBoundingClientRect().width ?? 0) - (document.querySelector('.keypadFloat[data-keypad-piece="portrait:actions"]')?.getBoundingClientRect().width ?? 0)) < 1`, 'the nav piece to return to the shared scale')
  const restored = await widths()
  check('GP-0E clearing the piece scale restores the shared size', Math.abs(restored.nav - restored.actions) < 1, restored)
  await evaluate(`window.__gamepadKeys = []; for (const type of ['keydown', 'keyup']) document.addEventListener(type, (event) => window.__gamepadKeys.push([type, event.key]), true); true`)

  const portrait = await evaluate(`(() => {
    const read = (node) => { const rect = node.getBoundingClientRect(); return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height } }
    return {
      pieces: [...document.querySelectorAll('.keypadFloat')].map((node) => ({ piece: node.dataset.keypadPiece, ...read(node) })),
      stage: read(document.querySelector('.playerStage')),
      screen: (() => { const node = document.querySelector('ruffle-player'); return node ? read(node) : null })(),
    }
  })()`)
  console.log('portrait layout:', JSON.stringify(portrait))
  await shot('portrait')
  const [nav, actions] = portrait.pieces
  check('GP-1 portrait splits into a nav piece and an action piece', nav?.piece === 'portrait:nav' && actions?.piece === 'portrait:actions')
  check('GP-2 pieces sit at the bottom corners, clear of each other',
    Math.abs(nav.bottom - actions.bottom) <= 1 && nav.right < actions.left && Math.abs(nav.bottom - (portrait.stage.bottom - 8)) <= 2)
  check('GP-3 the wheel piece is square', Math.abs(nav.width - nav.height) <= 2, { width: nav.width, height: nav.height })
  check('GP-4 a floating gamepad leaves the stage at full width', portrait.stage.left <= 1 && Math.abs(portrait.stage.width - 390) <= 1, [portrait.stage.width])

  for (const [keyId, key] of [['flash-a', ' '], ['flash-b', 'x'], ['gamepad-x', 'z'], ['gamepad-y', 'c'], ['gamepad-start', 'Enter'], ['gamepad-select', 'Escape']]) {
    await tap(await pointAt('portrait:actions', keyId))
    const pair = await lastPair()
    check(`GP-5 ${keyId} sends ${JSON.stringify(key)}`, JSON.stringify(pair) === JSON.stringify([['keydown', key], ['keyup', key]]), pair)
  }

  await tap(await pointAt('portrait:nav', 'flash-dpad', 'left'))
  const wheelPair = await lastPair()
  check('GP-6 the wheel left sector sends ArrowLeft', JSON.stringify(wheelPair) === JSON.stringify([['keydown', 'ArrowLeft'], ['keyup', 'ArrowLeft']]), wheelPair)

  const hub = await pointAt('portrait:nav', 'flash-dpad')
  await tap(hub)
  const hubPair = await lastPair()
  check('GP-7 the wheel hub sends Enter without a direction', JSON.stringify(hubPair) === JSON.stringify([['keydown', 'Enter'], ['keyup', 'Enter']]), hubPair)

  const up = await pointAt('portrait:nav', 'flash-dpad', 'up')
  const a = await pointAt('portrait:actions', 'flash-a')
  const b = await pointAt('portrait:actions', 'flash-b')
  await evaluate('window.__gamepadKeys = []; true')
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...up, id: 1 }, { ...a, id: 2 }, { ...b, id: 3 }] })
  await sleep(100)
  const held = await evaluate(`window.__gamepadKeys.filter(([type]) => type === 'keydown').map(([, key]) => key)`)
  check('GP-8 three fingers press the wheel and two action keys together', ['ArrowUp', ' ', 'x'].every((key) => held.includes(key)), held)
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(100)
  const released = await evaluate(`window.__gamepadKeys.filter(([type]) => type === 'keyup').map(([, key]) => key)`)
  check('GP-9 letting go releases every key', ['ArrowUp', ' ', 'x'].every((key) => released.includes(key)), released)

  await evaluate('window.__gamepadKeys = []; true')
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...a, id: 1 }] })
  await sleep(60)
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...b, id: 1 }] })
  await sleep(80)
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(80)
  const slide = await evaluate('window.__gamepadKeys')
  check('GP-10 sliding from A to B releases A and presses B',
    JSON.stringify(slide) === JSON.stringify([['keydown', ' '], ['keyup', ' '], ['keydown', 'x'], ['keyup', 'x']]), slide)

  await viewport(844, 390)
  await sleep(900)
  const landscape = await evaluate(`(() => {
    const read = (node) => { const rect = node.getBoundingClientRect(); return { piece: node.dataset.keypadPiece, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height } }
    return { pieces: [...document.querySelectorAll('.keypadFloat')].map(read), stage: (() => { const rect = document.querySelector('.playerStage').getBoundingClientRect(); return { left: rect.left, right: rect.right, width: rect.width } })() }
  })()`)
  console.log('landscape layout:', JSON.stringify(landscape))
  await shot('landscape')
  check('GP-11 landscape pieces sit at the bottom corners',
    landscape.pieces.length === 2 && Math.abs(landscape.pieces[0].bottom - landscape.pieces[1].bottom) <= 1 && landscape.pieces[0].right < landscape.pieces[1].left)
  check('GP-12 the landscape stage is not narrowed by a docked column', landscape.stage.width > 700, [landscape.stage.width])
  await tap(await pointAt('landscape:actions', 'gamepad-y'))
  const landscapeY = await lastPair()
  check('GP-13 the landscape Y key sends C', JSON.stringify(landscapeY) === JSON.stringify([['keydown', 'c'], ['keyup', 'c']]), landscapeY)

  // The largest floating size must still leave the six-key block's top (start/select) on screen.
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ style: 'gamepad-6', visible: true, placement: 'auto', scale: 1.6 })); window.dispatchEvent(new CustomEvent('xiaochao:keypadprefs')); true`)
  await waitFor(`document.querySelector('.keypadFloat[data-keypad-piece="landscape:actions"]')`, 'the scaled landscape action piece')
  await sleep(500)
  const maxScaled = await evaluate(`(() => {
    const node = document.querySelector('.keypadFloat[data-keypad-piece="landscape:actions"]')
    const rect = node.getBoundingClientRect()
    return { top: rect.top, bottom: rect.bottom, height: rect.height, viewport: innerHeight }
  })()`)
  check('GP-14B the largest landscape scale keeps the six-key block on screen', maxScaled.top >= -1 && maxScaled.bottom <= maxScaled.viewport + 1, maxScaled)
  await tap(await pointAt('landscape:actions', 'gamepad-select'))
  const scaledSelect = await lastPair()
  check('GP-14C start/select still work at the largest landscape scale', JSON.stringify(scaledSelect) === JSON.stringify([['keydown', 'Escape'], ['keyup', 'Escape']]), scaledSelect)
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ style: 'gamepad-6', visible: true, placement: 'auto' })); window.dispatchEvent(new CustomEvent('xiaochao:keypadprefs')); true`)
  await waitFor(`document.querySelector('.keypadFloat[data-keypad-piece="landscape:actions"]')`, 'the resting landscape action piece')

  await viewport(390, 844)
  await sleep(600)
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ style: 'gamepad-6', visible: true, placement: 'docked' })); window.dispatchEvent(new CustomEvent('xiaochao:keypadprefs')); true`)
  await waitFor(`document.querySelector('.flashKeypadFull .keyboardCanvas')?.dataset.keyCount === '7'`, 'the docked six-key gamepad')
  await sleep(600)
  const docked = await evaluate(`({ full: document.querySelectorAll('.flashKeypadFull').length, floats: document.querySelectorAll('.keypadFloat').length, keys: document.querySelector('.flashKeypadFull .keyboardCanvas')?.dataset.keyCount, canvas: (() => { const node = document.querySelector('ruffle-player'); if (!node) return null; const rect = node.getBoundingClientRect(); return { bottom: rect.bottom } })(), fullTop: (() => { const node = document.querySelector('.flashKeypadFull'); return node ? node.getBoundingClientRect().top : null })() })`)
  check('GP-14 docked portrait stays one piece below the screen', docked.full === 1 && docked.floats === 0 && docked.keys === '7' && docked.fullTop >= docked.canvas.bottom - 1, docked)
  await shot('docked')
} finally {
  ws?.close()
  chrome.kill()
  await sleep(300)
  fs.rmSync(PROFILE, { recursive: true, force: true })
}

console.log(`\n${results.filter((result) => result.ok).length}/${results.length} checks passed`)
if (results.some((result) => !result.ok)) process.exitCode = 1

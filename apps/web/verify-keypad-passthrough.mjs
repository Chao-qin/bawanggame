/* Browser checks for the floating keyboard's hit layer.
 *
 * The keyboard's box is as large as its keys' bounds; the gaps inside it are not keys. This script proves that a touch
 * in such a gap reaches the game under the keypad (and presses nothing), while a touch on a key still presses and
 * releases it, including a slide from one key to another.
 *
 * Needs a running app with a staged Flash game, like verify-gamepad.mjs:
 *   VERIFY_BASE_URL=http://127.0.0.1:4173/ pnpm verify:keypad-passthrough
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { getLayout } from './src/keyboard/layouts.js'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9358)
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:4173/'
const PROFILE = `/tmp/xiaochao-keypad-passthrough-${process.pid}`
const LAYOUT = getLayout('flash-six-portrait')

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

function check(id, ok, detail) {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`)
}

function groupBounds(group) {
  const keys = LAYOUT.keys.filter((key) => key.group === group)
  const left = Math.min(...keys.map(({ x }) => x))
  const top = Math.min(...keys.map(({ y }) => y))
  return {
    left, top,
    width: Math.max(...keys.map(({ x, width }) => x + width)) - left,
    height: Math.max(...keys.map(({ y, height }) => y + height)) - top,
  }
}

// A point in the piece's own layout units, on screen. KeyboardCanvas scales both axes uniformly and centres the design
// box, so this is the same arithmetic it uses.
function piecePoint(group, x, y, host) {
  const box = groupBounds(group)
  const scale = Math.min(host.width / box.width, host.height / box.height)
  return {
    x: host.left + (host.width - box.width * scale) / 2 + (x - box.left) * scale,
    y: host.top + (host.height - box.height * scale) / 2 + (y - box.top) * scale,
  }
}

async function hostOf(piece) {
  return evaluate(`(() => {
    const node = document.querySelector('.keypadFloat[data-keypad-piece="${piece}"] .keyboardCanvas')
    if (!node) return null
    const rect = node.getBoundingClientRect()
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  })()`)
}

async function tap(point, touchId = 1) {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: touchId, radiusX: 1, radiusY: 1, force: 1 }] })
  await sleep(70)
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(90)
}

const reset = () => evaluate(`window.__keypadKeys = []; window.__passthrough = []; true`)
const passthrough = () => evaluate('window.__passthrough.splice(-1)[0] || null')
const keys = () => evaluate('window.__keypadKeys.splice(0)')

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
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await send('Page.navigate', { url: BASE_URL })
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, 'the app')
  await sleep(1200)
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ style: 'gamepad-6', visible: true, placement: 'auto' })); window.dispatchEvent(new CustomEvent('xiaochao:keypadprefs')); true`)
  await evaluate(`location.hash = '#/play/flash/sample-game.swf?name=Star%20Catcher'; true`)
  await waitFor(`document.querySelector('ruffle-player')`, 'the Flash player')
  await sleep(2200)
  // The player reads the keypad choice when it mounts; set it again now that the route is open.
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ style: 'gamepad-6', visible: true, placement: 'auto' })); window.dispatchEvent(new CustomEvent('xiaochao:keypadprefs')); true`)
  await waitFor(`document.querySelectorAll('.keypadFloat').length === 2`, 'two floating gamepad pieces')
  await sleep(700)

  // The mechanism: the piece's box and the canvas take no pointer, and the key shapes do.
  const layers = await evaluate(`(() => {
    const piece = document.querySelector('.keypadFloat')
    const keys = document.querySelector('.keypadFloat .keyboardCanvas')
    const shapes = document.querySelectorAll('.keyboardHit rect, .keyboardHit circle, .keyboardHit path')
    return {
      piece: getComputedStyle(piece).pointerEvents,
      keys: keys.dataset.hit,
      canvas: getComputedStyle(keys.querySelector('.konvajs-content')).pointerEvents,
      shapes: shapes.length,
      shapePointer: shapes[0] ? getComputedStyle(shapes[0]).pointerEvents : null,
    }
  })()`)
  check('KP-0 the floating piece and canvas are transparent to pointers, the key shapes are targets',
    layers.piece === 'none' && layers.keys === 'true' && layers.canvas === 'none' && layers.shapes > 0 && layers.shapePointer === 'all', layers)

  await reset()
  await evaluate(`document.addEventListener('pointerdown', (event) => window.__passthrough.push({ target: event.target.tagName, inside: Boolean(event.target.closest?.('.keyboardCanvas')) }), true)
    document.addEventListener('keydown', (event) => window.__keypadKeys.push(['keydown', event.key]), true)
    document.addEventListener('keyup', (event) => window.__keypadKeys.push(['keyup', event.key]), true); true`)

  // Blank space inside the action piece, left of start/select and above A.
  const actionsHost = await hostOf('portrait:actions')
  const actionGap = piecePoint('actions', 4.0, 0.2, actionsHost)
  await tap(actionGap)
  const gapHit = await passthrough()
  const gapKeys = await keys()
  const gapPressed = await evaluate(`document.querySelector('.keypadFloat[data-keypad-piece="portrait:actions"] .keyboardCanvas').dataset.pressed`)
  check('KP-1 a gap in the action piece reaches the game and presses no key',
    gapHit && gapHit.inside === false && gapKeys.length === 0 && gapPressed === '', { hit: gapHit, keys: gapKeys, pressed: gapPressed })

  // Blank space in the wheel piece's box: the corner outside the wheel.
  const navHost = await hostOf('portrait:nav')
  const wheelGap = piecePoint('nav', 0.1, 1.2, navHost)
  await tap(wheelGap)
  const wheelGapHit = await passthrough()
  const wheelGapKeys = await keys()
  check('KP-2 a blank corner around the wheel reaches the game and presses no key',
    wheelGapHit && wheelGapHit.inside === false && wheelGapKeys.length === 0, { hit: wheelGapHit, keys: wheelGapKeys })

  // A key is still a key, and the pointer lands on the hit layer.
  await reset()
  const a = piecePoint('actions', 4.65, 3.55, actionsHost)
  await tap(a)
  const aHit = await passthrough()
  const aKeys = await keys()
  check('KP-3 tapping A presses and releases Space on the hit layer',
    aHit?.inside === true && JSON.stringify(aKeys) === JSON.stringify([['keydown', ' '], ['keyup', ' ']]), { hit: aHit, keys: aKeys })

  const left = piecePoint('nav', 0.612, 2.9, navHost)
  await tap(left)
  const leftKeys = await keys()
  check('KP-4 the wheel left sector still sends ArrowLeft', JSON.stringify(leftKeys) === JSON.stringify([['keydown', 'ArrowLeft'], ['keyup', 'ArrowLeft']]), leftKeys)

  // Slide from A to B: pointer capture and key-to-key handover must survive the transparent host.
  await reset()
  const b = piecePoint('actions', 6.25, 5.05, actionsHost)
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...a, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
  await sleep(70)
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...b, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
  await sleep(90)
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(90)
  const slide = await keys()
  check('KP-5 sliding from A to B releases A and presses B',
    JSON.stringify(slide) === JSON.stringify([['keydown', ' '], ['keyup', ' '], ['keydown', 'x'], ['keyup', 'x']]), slide)

  // The keyboard still receives its pointer capture: moving off the key must release it, not leave it held.
  await reset()
  const outside = { x: 5, y: 5 }
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...a, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
  await sleep(70)
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...outside, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
  await sleep(90)
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(90)
  const held = await evaluate(`document.querySelector('.keypadFloat[data-keypad-piece="portrait:actions"] .keyboardCanvas').dataset.pressed`)
  const gone = await keys()
  check('KP-6 dragging a held key off the keyboard releases it',
    held === '' && JSON.stringify(gone) === JSON.stringify([['keydown', ' '], ['keyup', ' ']]), { held, keys: gone })
} finally {
  ws?.close()
  chrome.kill()
  await sleep(300)
  fs.rmSync(PROFILE, { recursive: true, force: true })
}

console.log(`\n${results.filter((result) => result.ok).length}/${results.length} checks passed`)
if (results.some((result) => !result.ok)) process.exitCode = 1

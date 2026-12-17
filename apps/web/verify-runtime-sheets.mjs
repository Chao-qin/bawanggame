/* Browser checks for the runtime sheets in a turned (landscape-fallback) page, from docs/review-matrix.md's rotation
 * group. A phone in portrait that cannot lock its screen gets #root turned by 90°; the sheets over the game must still
 * take a finger, and the boot screen must not leave the stage's left strip showing beside it.
 *
 * Needs a running server with the Flash sample: VERIFY_BASE_URL=http://127.0.0.1:8080/ pnpm verify:runtime-sheets
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9348)
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:8080/'
const PROFILE = `/tmp/xiaochao-runtime-sheets-${process.pid}`
const SHOTS = process.env.VERIFY_SCREENSHOTS || ''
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

const chromeExited = new Promise((resolve) => {
  chrome.once('close', resolve)
  chrome.once('error', resolve)
})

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

async function waitFor(expression, description, attempts = 100) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await evaluate(`!!(${expression})`)) return true
    await sleep(100)
  }
  return false
}


// A finger drag in the visual viewport. On a turned page the sheet's own vertical axis is the screen's horizontal one.
async function drag(x, y, dx, dy) {
  const steps = 16
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  for (let step = 1; step <= steps; step += 1) {
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * step) / steps, y: y + (dy * step) / steps }] })
    await sleep(16)
  }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(500)
}

const LANDSCAPE = process.env.LAYOUT !== 'portrait'
const requestedLayout = LANDSCAPE ? 'landscape' : 'portrait'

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
  // This exercise starts after onboarding. DOM clicks could open the sheet behind the welcome dialog,
  // but the simulated finger would still correctly land on that dialog.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { localStorage.setItem('xiaochao.onboarded.v1', '1') } catch {}",
  })
  await send('Emulation.setDeviceMetricsOverride', TOUCH)
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })

  await send('Page.navigate', { url: BASE_URL })
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, 'the app')
  await evaluate(`localStorage.setItem('xiaochao.flashKeypad.v1', JSON.stringify({ layout: ${JSON.stringify(requestedLayout)} })); true`)
  await send('Page.navigate', { url: new URL('#/library/flash', BASE_URL).toString() })
  await waitFor(`[...document.querySelectorAll('.cardName')].some((el) => el.textContent.trim() === 'Fruit Madness')`, 'the Flash library')
  await evaluate(`[...document.querySelectorAll('.card')].find((card) => card.querySelector('.cardName')?.textContent.trim() === 'Fruit Madness')?.click(); true`)
  await waitFor(`[...document.querySelectorAll('button')].some((button) => button.textContent.trim() === '启动')`, 'the game menu')
  await evaluate(`[...document.querySelectorAll('button')].find((button) => button.textContent.trim() === '启动')?.click(); true`)
  // The player adds this flag while a runtime starts (RuntimeStatus.jsx); the local game loads too fast to catch its
  // boot layer reliably, so the CSS contract is checked on the same flag the component sets.
  const boot = await evaluate(`(() => {
    const player = document.querySelector('.player')
    const toolbar = document.querySelector('.runtimeToolbar')
    document.body.classList.add('runtimeStarting')
    // Simulate a React re-render rewriting the player's className (orientation settling, toolbar layout): the body
    // flag must survive it, unlike the previous imperatively added .player class.
    player.className = player.className
    const after = getComputedStyle(player, '::after')
    const stage = document.querySelector('.playerStage').getBoundingClientRect()
    const box = player.getBoundingClientRect()
    const toggle = document.querySelector('.runtimeToolbarToggle')?.getBoundingClientRect()
    const toolbarStyle = toolbar && getComputedStyle(toolbar)
    const state = {
      turned: document.documentElement.dataset.forcedRotation === 'cw',
      starting: document.body.classList.contains('runtimeStarting'),
      after: { content: after.content, position: after.position, background: after.backgroundColor, z: after.zIndex },
      overlay: after.content !== 'none' && after.position === 'absolute' && after.backgroundColor.includes('234') && after.backgroundColor.includes('223'),
      stage: { left: stage.left, top: stage.top, width: stage.width, height: stage.height },
      player: { left: box.left, top: box.top, width: box.width, height: box.height },
      centerDelta: Math.abs((stage.left + stage.width / 2) - (box.left + box.width / 2)),
      toggleCenterDelta: toggle ? Math.abs((toggle.left + toggle.width / 2) - (box.left + box.width / 2)) : null,
      toolbarVisibility: toolbarStyle?.visibility,
    }
    document.body.classList.remove('runtimeStarting')
    return state
  })()`)
  check('SHEET-0 the landscape fallback turned the page', boot.turned === LANDSCAPE, boot)
  check('SHEET-1 the boot screen paints the whole player, not only an inset stage', boot.starting && boot.overlay && boot.stage.left <= 1 && boot.centerDelta <= 1, boot)
  check('SHEET-1B the toolbar stays out of the boot screen, even after a player re-render', boot.toolbarVisibility === 'hidden' && boot.starting, { toolbarVisibility: boot.toolbarVisibility, starting: boot.starting })
  const failedToolbar = await evaluate(`(() => {
    document.body.classList.add('runtimeFailed')
    const toolbar = document.querySelector('.runtimeToolbar')
    const visibility = getComputedStyle(toolbar).visibility
    document.body.classList.remove('runtimeFailed')
    return visibility
  })()`)
  check('SHEET-1E a failed runtime keeps the toolbar (its back is the only on-screen exit)', failedToolbar === 'visible', { failedToolbar })
  check('SHEET-1C the stage fills the turned player, so the game is centred', boot.stage.left <= 1 && (boot.turned ? boot.stage.top <= 1 && boot.stage.width >= boot.player.width - 1 : true), { stage: boot.stage, player: boot.player })
  await shot(`${requestedLayout}-boot`)

  await waitFor(`!document.querySelector('.runtimeBoot')`, 'the game', 400)
  await sleep(300)
  if (LANDSCAPE) {
    if (!(await evaluate(`document.querySelector('.runtimeToolbar')?.classList.contains('runtimeToolbarCollapsed') ?? false`))) {
      await evaluate(`document.querySelector('.runtimeToolbarToggle').click(); true`)
      await sleep(400)
    }
    const collapsed = await evaluate(`(() => {
      const box = document.querySelector('.player').getBoundingClientRect()
      const toggle = document.querySelector('.runtimeToolbarToggle').getBoundingClientRect()
      return { collapsed: document.querySelector('.runtimeToolbar').classList.contains('runtimeToolbarCollapsed'), centerDelta: Math.abs(toggle.left + toggle.width / 2 - (box.left + box.width / 2)), leftDelta: Math.abs(toggle.left - box.left) }
    })()`)
    check('SHEET-1D the landscape toggle stays docked to the side instead of the middle', collapsed.collapsed && collapsed.leftDelta <= 1, collapsed)
  }
  if (await evaluate(`document.querySelector('.runtimeToolbar')?.classList.contains('runtimeToolbarCollapsed') ?? false`)) {
    await evaluate(`document.querySelector('.runtimeToolbarToggle').click(); true`)
    await sleep(400)
  }
  await evaluate(`document.querySelector('.runtimeToolbar [aria-label="设置"]')?.click(); true`)
  await waitFor(`document.querySelector('.runtimeSheet')?.getBoundingClientRect().height > 0`, 'the settings sheet')
  await sleep(700)
  // A scheme's page is the tallest sheet content: the built-in scheme is always in the list.
  await evaluate(`document.querySelector('.schemeEntry')?.click(); true`)
  await sleep(800)
  const sheet = await evaluate(`(() => {
    const popup = document.querySelector('.runtimeSheet')?.closest('.adm-popup')
    const content = document.querySelector('.runtimeSettingsTabs > .adm-tabs-content')
    return {
      scrollHeight: content?.scrollHeight || 0,
      clientHeight: content?.clientHeight || 0,
      popupTouch: popup && getComputedStyle(popup).touchAction,
      sheetTouch: document.querySelector('.runtimeSheet') && getComputedStyle(document.querySelector('.runtimeSheet')).touchAction,
    }
  })()`)
  check('SHEET-2 the popup wrapper no longer blocks its sheet (antd’s inline touch-action: none)', sheet.popupTouch === 'pan-x pan-y' || sheet.popupTouch === 'pan-y', sheet)
  check('SHEET-3 the scheme page is taller than the sheet', sheet.scrollHeight > sheet.clientHeight + 40, sheet)
  await shot(`${requestedLayout}-sheet`)

  const point = await evaluate(`(() => {
    const content = document.querySelector('.runtimeSettingsTabs > .adm-tabs-content')
    const box = content.getBoundingClientRect()
    if (document.documentElement.dataset.forcedRotation === 'cw') return { x: 390 - (box.top + box.height / 2), y: box.left + box.width / 2 }
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
  })()`)
  await evaluate(`document.querySelector('.runtimeSettingsTabs > .adm-tabs-content').scrollTop = 100; true`)
  // A turned sheet scrolls down when the finger moves right: the screen's rightward drag is the turned sheet's
  // scroll-down drag. Portrait: up.
  if (LANDSCAPE) await drag(point.x, point.y, 220, 0)
  else await drag(point.x, point.y, 0, -220)
  const scrolled = await evaluate(`document.querySelector('.runtimeSettingsTabs > .adm-tabs-content').scrollTop`)
  check('SHEET-4 a finger scrolls the sheet with the content, on the turned page too', scrolled > 100, { scrolled, point })
  // Some fullscreen browsers retarget the touch to #root. The shim maps that event and rotated-scroll finds the sheet
  // under the mapped point; simulate it with a synthetic touch whose target is the root.
  if (LANDSCAPE) {
    const retargeted = await evaluate(`(() => {
      const root = document.getElementById('root')
      const content = document.querySelector('.runtimeSettingsTabs > .adm-tabs-content')
      content.scrollTop = 100
      const box = content.getBoundingClientRect()
      const layoutX = box.left + box.width / 2
      const layoutY = box.top + box.height / 2
      const width = innerWidth
      const physicalX = width - layoutY
      const physicalY = layoutX
      const touch = (x, y) => new Touch({ identifier: 99, target: root, clientX: x, clientY: y, pageX: x, pageY: y, screenX: 0, screenY: 0, radiusX: 2, radiusY: 2, force: 1 })
      const fire = (type, x, y) => {
        const t = touch(x, y)
        const list = type === 'touchend' ? [] : [t]
        root.dispatchEvent(new TouchEvent(type, { touches: list, targetTouches: list, changedTouches: [t], bubbles: true, cancelable: true }))
      }
      fire('touchstart', physicalX, physicalY)
      fire('touchmove', physicalX + 60, physicalY)
      fire('touchend', physicalX + 60, physicalY)
      return content.scrollTop
    })()`)
    check('SHEET-5 a fullscreen-retargeted touch to #root still scrolls the sheet', retargeted > 100, { retargeted })
    // If the browser's hit test also reports the fullscreen element, the last open popup's scroller is used.
    const blindRetarget = await evaluate(`(() => {
      const root = document.getElementById('root')
      const content = document.querySelector('.runtimeSettingsTabs > .adm-tabs-content')
      content.scrollTop = 100
      const box = content.getBoundingClientRect()
      const layoutX = box.left + box.width / 2
      const layoutY = box.top + box.height / 2
      const physicalX = innerWidth - layoutY
      const physicalY = layoutX
      const original = document.elementFromPoint
      document.elementFromPoint = () => root
      const touch = (x, y) => new Touch({ identifier: 98, target: root, clientX: x, clientY: y, pageX: x, pageY: y, screenX: 0, screenY: 0, radiusX: 2, radiusY: 2, force: 1 })
      const fire = (type, x, y) => {
        const t = touch(x, y)
        const list = type === 'touchend' ? [] : [t]
        root.dispatchEvent(new TouchEvent(type, { touches: list, targetTouches: list, changedTouches: [t], bubbles: true, cancelable: true }))
      }
      fire('touchstart', physicalX, physicalY)
      fire('touchmove', physicalX + 60, physicalY)
      fire('touchend', physicalX + 60, physicalY)
      document.elementFromPoint = original
      return content.scrollTop
    })()`)
    check('SHEET-6 a retargeted touch still scrolls when the hit test reports the fullscreen root', blindRetarget > 100, { blindRetarget })
    // A popup with no vertical scroller (picker/dialog) owns the gesture: the sheet below must not move.
    const sheltered = await evaluate(`(() => {
      const root = document.getElementById('root')
      const content = document.querySelector('.runtimeSettingsTabs > .adm-tabs-content')
      content.scrollTop = 100
      const fake = document.createElement('div')
      fake.className = 'adm-popup'
      const child = document.createElement('div')
      child.textContent = 'no scroller'
      fake.appendChild(child)
      document.querySelector('.runtime-overlay-root').appendChild(fake)
      const original = document.elementFromPoint
      document.elementFromPoint = () => child
      const touch = (x, y) => new Touch({ identifier: 97, target: root, clientX: x, clientY: y, pageX: x, pageY: y, screenX: 0, screenY: 0, radiusX: 2, radiusY: 2, force: 1 })
      const fire = (type, x, y) => {
        const t = touch(x, y)
        const list = type === 'touchend' ? [] : [t]
        root.dispatchEvent(new TouchEvent(type, { touches: list, targetTouches: list, changedTouches: [t], bubbles: true, cancelable: true }))
      }
      fire('touchstart', 100, 100)
      fire('touchmove', 160, 100)
      fire('touchend', 160, 100)
      const top = content.scrollTop
      fake.remove()
      document.elementFromPoint = original
      return top
    })()`)
    check('SHEET-7 a retargeted touch on a popup without a scroller leaves the sheet below still', sheltered === 100, { sheltered })

    // A WebView that never delivers touch events still delivers pointer events; the 80 ms pointer fallback drives it.
    const pointerOnly = await evaluate(`(async () => {
      const content = document.querySelector('.runtimeSettingsTabs > .adm-tabs-content')
      content.scrollTop = 100
      const box = content.getBoundingClientRect()
      const layoutX = box.left + box.width / 2
      const layoutY = box.top + box.height / 2
      const physicalX = innerWidth - layoutY
      const physicalY = layoutX
      const target = document.elementFromPoint(layoutX, layoutY)
      const fire = (type, x, y) => target.dispatchEvent(new PointerEvent(type, { pointerId: 55, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true }))
      fire('pointerdown', physicalX, physicalY)
      await new Promise((resolve) => setTimeout(resolve, 120))
      fire('pointermove', physicalX + 60, physicalY)
      fire('pointerup', physicalX + 60, physicalY)
      return content.scrollTop
    })()`)
    check('SHEET-8 a pointer-only browser still scrolls the sheet', pointerOnly > 100, { pointerOnly })
  }
  await shot(`${requestedLayout}-sheet-scrolled`)
} catch (error) {
  console.error(error)
  results.push({ id: 'crash', ok: false })
} finally {
  try { ws?.close() } catch {}
  try { chrome.kill('SIGKILL') } catch {}
  await Promise.race([chromeExited, sleep(2000)])
  fs.rmSync(PROFILE, { recursive: true, force: true })
}

const failed = results.filter((result) => !result.ok)
console.log(failed.length ? `${failed.length} check(s) failed` : 'all checks passed')
process.exit(failed.length ? 1 : 0)

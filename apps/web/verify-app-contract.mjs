/* Browser checks for docs/app-interaction-contract.md.
 *
 * Needs a running server with the game lists, like verify.mjs:
 *   VERIFY_BASE_URL=http://127.0.0.1:8080/ pnpm verify:app-contract
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9342)
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:8080/'
const PROFILE = `/tmp/xiaochao-app-contract-${process.pid}`
const TOUCH = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
const DESKTOP = { width: 390, height: 844, deviceScaleFactor: 2, mobile: false }
const HEADER_ACTION_NAMES = `[...document.querySelectorAll('.headerActions .headerAction')].map((button) => button.getAttribute('aria-label') || '')`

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

function check(id, ok, detail) {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`)
}

async function waitFor(expression, description, attempts = 50) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await evaluate(`!!(${expression})`)) return
    await sleep(100)
  }
  throw new Error(`timeout waiting for ${description}`)
}

function url(hash = '', query = '') {
  const target = new URL(BASE_URL)
  target.search = query
  target.hash = hash
  return target.toString()
}

async function load(hash, { query = '', width = TOUCH.width, height = TOUCH.height, screenWidth = width, screenHeight = height, touch = true } = {}) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, screenWidth, screenHeight, deviceScaleFactor: 2, mobile: touch })
  await send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: touch ? 5 : 1 })
  await send('Emulation.setEmulatedMedia', { features: [] })
  await send('Page.navigate', { url: url(hash, query) })
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, `app at ${hash || '/'}`)
  await sleep(600)
  await evaluate(`(() => { const close = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '知道了' && b.getClientRects().length); if (close) close.click(); return true })()`)
  await sleep(350)
}

async function mobilePage() {
  await load('#/library/flash')
  await waitFor(`document.querySelectorAll('.card').length > 0`, 'the Flash library game list')
}

async function forcePseudo(selector, states) {
  const document = await send('DOM.getDocument')
  const node = await send('DOM.querySelector', { nodeId: document.root.nodeId, selector })
  if (!node.nodeId) throw new Error(`no element for ${selector}`)
  await send('CSS.forcePseudoState', { nodeId: node.nodeId, forcedPseudoClasses: states })
  return node.nodeId
}

async function readStyle(selector) {
  return evaluate(`(() => { const s = getComputedStyle(document.querySelector(${JSON.stringify(selector)})); return { border: s.borderTopColor, background: s.backgroundColor } })()`)
}

/** The card hover contract is a lifted artwork, not a border on the card itself. */
async function readCardHover(selector) {
  return evaluate(`(() => {
    const card = document.querySelector(${JSON.stringify(selector)})
    if (!card) return null
    const art = card.querySelector('.gameArtwork, .flashCover, .bplusCoverArt')
    const s = art ? getComputedStyle(art) : null
    return { transform: s?.transform || '', shadow: s?.boxShadow || '' }
  })()`)
}

/** Computed durations of a temporary element with an inline 1s animation and transition. */
function readMotionProbe() {
  return evaluate(`(() => {
    const el = document.createElement('div')
    el.style.cssText = 'position:fixed;left:-10px;top:-10px;width:1px;height:1px;animation:app-contract-probe 1s linear infinite;transition:opacity 1s linear;'
    document.body.appendChild(el)
    const style = getComputedStyle(el)
    const durations = { animationDuration: style.animationDuration, transitionDuration: style.transitionDuration }
    el.remove()
    return durations
  })()`)
}

try {
  let tabs
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      tabs = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()
      if (tabs.length) break
    } catch {}
    await sleep(100)
  }
  if (!tabs?.length) throw new Error('Chromium debugging endpoint did not start')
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
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: "try { localStorage.setItem('xiaochao.onboarded.v1', '1') } catch {}",
  })
  await send('DOM.enable')
  await send('CSS.enable')

  // ENTRY-4: the browser keeps its PWA affordances. The add-shortcut entry is hidden for now, replaced by the app download.
  await mobilePage()
  const browserActions = await evaluate(HEADER_ACTION_NAMES)
  check('ENTRY-4 browser keeps the header to search and notices', browserActions.length === 2 && browserActions.includes('搜索游戏') && !browserActions.includes('添加到桌面'), browserActions)
  await load('#/me')
  await waitFor(`document.querySelector('.settingsPage')`, 'the profile page')
  const downloadEntry = await evaluate(`document.body.innerText.includes('下载手机 App')`)
  check('ENTRY-4b the profile keeps the app download entry', downloadEntry)
  await load('#/library/flash')
  await waitFor(`document.querySelectorAll('.card').length > 0`, 'the Flash library after the profile check')

  // STATE-1: a switch right after a flick still restores the tab's place. The position must still be unrecorded
  // when the click starts: reset to 0 and let that scroll event settle, then set the new position and click in one
  // synchronous task, so the flick's trailing scroll event has not run yet and only the navigation-time read sees it.
  await evaluate(`(() => {
    const main = document.querySelector('.main')
    // A sparse Flash library now uses compact rows. Give this test a real scroll range even with no installed games.
    const list = main.querySelector('.pane:not([hidden]) .listView')
    if (list && main.scrollHeight - main.clientHeight < 150) list.style.minHeight = (main.clientHeight + 220) + 'px'
    main.scrollTop = 0
    return true
  })()`)
  await sleep(300)
  await evaluate(`(() => { const main = document.querySelector('.main'); main.scrollTop = 120; document.querySelectorAll('.bplusPlatforms button')[1].click(); return true })()`)
  await sleep(1100)
  await evaluate(`[...document.querySelectorAll('.bplusPlatforms button')].find((node) => node.textContent === 'Flash').click(); true`)
  await sleep(1300)
  const restored = await evaluate(`document.querySelector('.main').scrollTop`)
  check('STATE-1 quick tab switch restores scrollTop', restored === 120, { restored })

  // STATE-2: the active tab returns to the top.
  await evaluate(`document.querySelector('.main').scrollTop = 600; true`)
  await sleep(300)
  await evaluate(`[...document.querySelectorAll('.bplusPlatforms button')].find((node) => node.textContent === 'Flash').click(); true`)
  await sleep(900)
  const reselected = await evaluate(`document.querySelector('.main').scrollTop`)
  check('STATE-2 active tab tap returns to the top', reselected === 0, { reselected })

  // STATE-3: refreshing data does not yank the list to the top. The library heading no longer carries a 刷新 button,
  // so exercise the same contract on the Java store, whose heading still does.
  await evaluate(`(() => {
    const tab = [...document.querySelectorAll('.bplusPlatforms button')].find((item) => item.textContent.includes('Java 商城'))
    tab?.click()
    return Boolean(tab)
  })()`)
  await waitFor(`document.querySelectorAll('.storeCard').length > 0`, 'the Java store list for the refresh check', 200)
  await sleep(500)
  await evaluate(`document.querySelector('.main').scrollTop = 800; true`)
  await sleep(300)
  const refreshed = await evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '刷新' && b.getClientRects().length)
    if (!button) return 'no refresh button'
    button.click()
    return true
  })()`)
  await sleep(1500)
  const afterRefresh = await evaluate(`(() => { const main = document.querySelector('.main'); return { top: main.scrollTop, max: main.scrollHeight - main.clientHeight } })()`)
  check('STATE-3 refresh keeps the scroll position', refreshed === true && afterRefresh.top > 0 && afterRefresh.top === Math.min(800, afterRefresh.max), { refreshed, afterRefresh })
  await evaluate(`[...document.querySelectorAll('.bplusPlatforms button')].find((node) => node.textContent === 'Flash').click(); true`)
  await waitFor(`document.querySelectorAll('.pane:not([hidden]) .card').length > 0`, 'the Flash library after the refresh check', 200)
  await sleep(500)

  // TOUCH-1/2: hover is inert on touch; the press state answers.
  const tabSelector = '.bplusPlatforms button:not(.isActive)'
  const touchBefore = await readStyle(tabSelector)
  await forcePseudo(tabSelector, ['hover'])
  const touchHover = await readStyle(tabSelector)
  await forcePseudo(tabSelector, ['active'])
  const touchActive = await readStyle(tabSelector)
  await forcePseudo(tabSelector, [])
  check('TOUCH-1 hover does not stick on touch', touchHover.background === touchBefore.background, { touchBefore, touchHover })
  check('TOUCH-2 press feedback shows on touch', touchActive.background !== touchBefore.background, { touchBefore, touchActive })

  const cardBefore = await readStyle('.card')
  await forcePseudo('.card', ['active'])
  const cardActive = await readStyle('.card')
  await forcePseudo('.card', [])
  check('TOUCH-2 card shows a press state on touch', cardActive.background !== cardBefore.background || cardActive.border !== cardBefore.border, { cardBefore, cardActive })

  const headerActionBefore = await readStyle('.headerActions .headerAction')
  await forcePseudo('.headerActions .headerAction', ['active'])
  const headerActionActive = await readStyle('.headerActions .headerAction')
  await forcePseudo('.headerActions .headerAction', [])
  check('TOUCH-2 header action shows a press state on touch', headerActionActive.background !== headerActionBefore.background, { headerActionBefore, headerActionActive })

  // ENTRY-1: the packaged host shows no browser affordance.
  await load('#/library/j2me', { query: '?host=rn' })
  const packaged = await evaluate(`({
    actions: ${HEADER_ACTION_NAMES},
    desktop: document.body.innerText.includes('桌面版网站'),
  })`)
  check('ENTRY-1 packaged host has no install shortcut, app download or desktop notice', !packaged.actions.includes('添加到桌面') && !packaged.actions.includes('下载手机 App') && !packaged.desktop, packaged)

  // ENTRY-1 (discriminative): emulate a phone browsing with 「桌面版网站」 — a narrow screen laid out much wider
  // than it, with a coarse pointer — so the notice does have a reason to render. It appears in the browser host and
  // stays hidden in the packaged host, which proves the packaged guard rather than the viewport.
  const desktopSite = { width: 980, height: 844, screenWidth: 390, screenHeight: 844, touch: true }
  await load('#/library/j2me', desktopSite)
  const desktopNotice = await evaluate(`({
    notice: document.body.innerText.includes('桌面版网站'),
    desktopSite: matchMedia('(pointer: coarse)').matches && innerWidth > screen.width * 1.3,
  })`)
  check('ENTRY-1 browser host shows the desktop-site notice on a desktop-mode phone', desktopNotice.notice && desktopNotice.desktopSite, desktopNotice)
  await load('#/library/j2me', { ...desktopSite, query: '?host=rn' })
  const packagedDesktopMode = await evaluate(`({
    notice: document.body.innerText.includes('桌面版网站'),
    actions: ${HEADER_ACTION_NAMES},
  })`)
  check('ENTRY-1 packaged host hides the desktop-site notice even in desktop mode', !packagedDesktopMode.notice && !packagedDesktopMode.actions.includes('添加到桌面') && !packagedDesktopMode.actions.includes('下载手机 App'), packagedDesktopMode)

  // Fine pointer: hover works and the touch-only press state does not.
  await load('#/library/flash', { touch: false })
  await waitFor(`document.querySelectorAll('.card').length > 0`, 'the Flash library game list for the fine-pointer check')
  const desktopBefore = await readStyle('.card')
  const cardHoverBefore = await readCardHover('.card')
  await forcePseudo('.card', ['hover'])
  await sleep(350)
  const desktopHover = await readCardHover('.card')
  await forcePseudo('.card', ['active'])
  const desktopActive = await readStyle('.card')
  await forcePseudo('.card', [])
  check('TOUCH-1 hover lifts the artwork on a fine pointer', desktopHover.transform !== cardHoverBefore.transform && desktopHover.shadow !== cardHoverBefore.shadow, { cardHoverBefore, desktopHover })
  check('TOUCH-2 press feedback is touch-only', desktopActive.background === desktopBefore.background, { desktopBefore, desktopActive })

  // MOTION-2: reduced motion reaches CSS without a per-component rule.
  await load('#/keyboard')
  await waitFor(`document.querySelector('.subPageBody')`, 'the keyboard subpage')
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await sleep(200)
  const reduced = await evaluate(`({ matches: matchMedia('(prefers-reduced-motion: reduce)').matches, scroll: getComputedStyle(document.querySelector('.subPageBody')).scrollBehavior })`)
  const reducedMotion = await readMotionProbe()
  check('MOTION-2 reduced motion turns smooth scrolling off', reduced.matches && reduced.scroll === 'auto', reduced)
  check('MOTION-2 reduced motion stops animations and transitions', parseFloat(reducedMotion.animationDuration) < 0.001 && parseFloat(reducedMotion.transitionDuration) < 0.001, reducedMotion)
  await send('Emulation.setEmulatedMedia', { features: [] })
  await load('#/keyboard')
  await waitFor(`document.querySelector('.subPageBody')`, 'the keyboard subpage')
  const normal = await evaluate(`({ scroll: getComputedStyle(document.querySelector('.subPageBody')).scrollBehavior })`)
  const normalMotion = await readMotionProbe()
  check('MOTION-2 normal motion scrolls smoothly', normal.scroll === 'smooth', normal)
  check('MOTION-2 normal motion keeps animation and transition durations', parseFloat(normalMotion.animationDuration) > 0 || parseFloat(normalMotion.transitionDuration) > 0, normalMotion)

  const failed = results.filter((result) => !result.ok)
  console.log(`\nRESULT ${failed.length ? 'FAIL' : 'PASS'} (${results.length - failed.length}/${results.length})`)
  if (failed.length) process.exitCode = 1
} catch (error) {
  console.error('VERIFY FAILED:', error.message)
  process.exitCode = 1
} finally {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: 0, method: 'Browser.close' }))
  else chrome.kill('SIGTERM')
  const timer = setTimeout(() => chrome.kill('SIGKILL'), 2000)
  await chromeExited
  clearTimeout(timer)
  ws?.close()
  fs.rmSync(PROFILE, { recursive: true, force: true })
}

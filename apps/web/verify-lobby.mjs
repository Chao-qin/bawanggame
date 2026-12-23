/* Browser check for the tab-level netplay lobby, live public rooms, room matching, classic-console keypads and the
 * emulator refresh guard. Start the Node server first:
 *   PORT=8080 pnpm --filter @xiaochao/server start
 *   VERIFY_BASE_URL=http://127.0.0.1:8080/ pnpm verify:lobby
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9361)
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:8080/'
const SHOTS = process.env.VERIFY_SCREENSHOTS || ''
const PROFILE = `/tmp/xiaochao-lobby-${process.pid}`
const WS_BASE = BASE_URL.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:').replace(/\/$/, '')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

fs.rmSync(PROFILE, { recursive: true, force: true })
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--no-proxy-server', '--disable-gpu-sandbox', '--disable-dev-shm-usage',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required',
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE}`, '--window-size=1280,900', '--lang=zh-CN', 'about:blank',
], { stdio: 'ignore' })

let ws
let nextId = 0
const pending = new Map()
const results = []
const errors = []
const externalSockets = []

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

async function shot(name) {
  if (!SHOTS) return
  fs.mkdirSync(SHOTS, { recursive: true })
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(data, 'base64'))
}

let navigationCount = 0
async function navigate(hash) {
  const url = new URL(hash, BASE_URL)
  url.searchParams.set('verify', String(++navigationCount))
  await send('Page.navigate', { url: url.toString() })
  await waitFor(`document.getElementById('root')?.childElementCount > 0 && location.hash === ${JSON.stringify(hash)}`, `the app at ${hash}`)
  await sleep(700)
}

async function clickButton(text) {
  return evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === ${JSON.stringify(text)})
    if (!button) return false
    button.click()
    return true
  })()`)
}

async function setInput(selector, value) {
  return evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)})
    if (!input) return false
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, ${JSON.stringify(value)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
}

function externalSocket(path, payloads = []) {
  const client = new WebSocket(`${WS_BASE}${path}`)
  externalSockets.push(client)
  const messages = []
  const waiters = []
  client.addEventListener('message', (event) => {
    let message
    try { message = JSON.parse(String(event.data)) } catch { return }
    const index = waiters.findIndex((waiter) => waiter.predicate(message))
    if (index >= 0) waiters.splice(index, 1)[0].resolve(message)
    else messages.push(message)
  })
  client.addEventListener('open', () => { for (const payload of payloads) client.send(JSON.stringify(payload)) })
  client.addEventListener('error', () => {
    const index = waiters.length ? 0 : -1
    if (index >= 0) waiters.splice(index, 1)[0].reject(new Error(`external socket failed: ${path}`))
  })
  const next = (predicate = () => true) => {
    const index = messages.findIndex(predicate)
    if (index >= 0) return Promise.resolve(messages.splice(index, 1)[0])
    return new Promise((resolve, reject) => waiters.push({ predicate, resolve, reject }))
  }
  return { client, next }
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
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails?.text || message.params.exceptionDetails?.exception?.description || 'exception')
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      const text = message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ')
      if (!/Failed to load emulator\.min\.(js|css)|Failed to load resource: the server responded with a status of (404|503)/.test(text)) errors.push(`console.error: ${text}`)
    }
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      const text = message.params.entry.text
      if (!/Failed to load resource: the server responded with a status of (404|503)/.test(text)) errors.push(text)
    }
    const entry = message.id && pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    clearTimeout(entry.timer)
    if (message.error) entry.reject(new Error(message.error.message))
    else entry.resolve(message.result)
  }
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Page.enable')
  await send('DOM.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })

  // --- Tab-level lobby + live public directory from external rooms ---
  const btHost = externalSocket('/__bt?mode=create&room=match-open&name=MatchHost&net=auto')
  await btHost.next((message) => message.t === 'hi')
  const streamHost = externalSocket('/__play?mode=create&name=StreamHost', [{ t: 'auth', pass: '', gameId: 'demo.swf' }])
  const streamHi = await streamHost.next((message) => message.t === 'hi')
  const streamCode = String(streamHi.room)

  await navigate('#/netplay')
  await waitFor(`document.querySelector('.netplayLobby') && document.querySelector('.netplayLive')?.textContent.includes('实时更新')`, 'the live lobby tab', 200)
  const navState = await evaluate(`(() => {
    const nav = document.querySelector('.bplusNav')
    const items = nav ? [...nav.querySelectorAll('.bplusNavItem:not(.bplusNavExtra)')].map((node) => ({ label: node.getAttribute('aria-label'), active: node.classList.contains('isActive') })) : []
    return { items: items.length, active: items.find((item) => item.active)?.label || '', subPage: Boolean(document.querySelector('.subPage')), hasSubpage: document.querySelector('.appShell')?.classList.contains('has-subpage') }
  })()`)
  check('lobby-is-top-level-nav-tab', navState.items === 6 && navState.active === '联机大厅' && !navState.subPage && !navState.hasSubpage, navState)

  await waitFor(`document.querySelectorAll('.netplayRoom').length >= 2`, 'public rooms from /__lobby', 200)
  const roomCards = await evaluate(`[...document.querySelectorAll('.netplayRoom')].map((node) => node.textContent.replace(/\\s+/g, ' ').trim())`)
  check('lobby-lists-open-public-rooms', roomCards.some((text) => text.includes('match-open') && text.includes('MatchHost')) && roomCards.some((text) => text.includes(streamCode) && text.includes('demo')), roomCards)
  await shot('lobby-desktop')

  // Search and clear, then mode filter.
  await setInput('.netplayRoomSearch input', '不存在zzz')
  await waitFor(`document.querySelector('.netplayEmptyNote')`, 'empty search note', 100)
  check('lobby-search-empty-and-clear', await evaluate(`(() => {
    const note = document.querySelector('.netplayEmptyNote')
    const clear = note?.querySelector('.netplayTextButton')
    if (!clear) return false
    clear.click()
    return true
  })()`), undefined)
  await waitFor(`document.querySelectorAll('.netplayRoom').length >= 2`, 'rooms after clearing search', 100)
  await evaluate(`[...document.querySelectorAll('.netplayFilter .uiChip')].find((node) => node.textContent.includes('共享控制'))?.click(); true`)
  await waitFor(`document.querySelectorAll('.netplayRoom').length === 1 && document.querySelector('.netplayRoom')?.textContent.includes(${JSON.stringify(streamCode)})`, 'the shared room filter', 100)
  await evaluate(`[...document.querySelectorAll('.netplayFilter .uiChip')].find((node) => node.textContent.startsWith('全部'))?.click(); true`)
  await waitFor(`document.querySelectorAll('.netplayRoom').length >= 2`, 'all rooms restored', 100)
  const sortState = await evaluate(`(() => {
    const chips = [...document.querySelectorAll('.netplaySort .uiChip')]
    const labels = chips.map((node) => node.textContent.trim())
    chips.find((node) => node.textContent.trim() === '最新')?.click()
    return labels
  })()`)
  check('lobby-sort-controls', sortState.includes('推荐') && sortState.includes('最新') && sortState.includes('空位多'), sortState)

  // Stream quick match opens the join page with the code prefilled.
  await evaluate(`[...document.querySelectorAll('[aria-label="匹配模式"] .uiChip')].find((node) => node.textContent.trim() === '共享控制')?.click(); true`)
  await setInput('.netplayMatchQuery input', 'demo')
  await waitFor(`document.querySelector('.netplayMatchPreview')?.textContent.includes(${JSON.stringify(streamCode)})`, 'stream match preview', 100)
  await clickButton('快速匹配')
  await waitFor(`location.hash.startsWith('#/flash-room') && location.hash.includes(${JSON.stringify(streamCode)})`, 'stream match opens the join page', 100)
  await waitFor(`document.querySelector('.settingsPage input[placeholder="六位房间号"]')?.value === ${JSON.stringify(streamCode)}`, 'the matched room code prefilled', 100)
  const flashPrefill = await evaluate(`document.querySelector('.settingsPage input[placeholder="六位房间号"]')?.value || ''`)
  check('lobby-match-stream-opens-room', flashPrefill === streamCode, flashPrefill)

  // Java quick match joins the open public room and shows its seats.
  await navigate('#/netplay')
  await waitFor(`document.querySelectorAll('.netplayRoom').length >= 2`, 'lobby rooms after returning', 200)
  await evaluate(`[...document.querySelectorAll('[aria-label="匹配模式"] .uiChip')].find((node) => node.textContent.trim() === 'Java 蓝牙')?.click(); true`)
  await setInput('.netplayMatchQuery input', 'match-open')
  await clickButton('快速匹配')
  await waitFor(`document.querySelector('.netplayReadyCard')?.textContent.includes('match-open')`, 'java match ready room', 150)
  const matched = await evaluate(`(() => {
    const card = document.querySelector('.netplayReadyCard')
    const seats = [...card.querySelectorAll('.netplaySeat')]
    return { title: card.textContent, occupied: seats.filter((node) => !node.classList.contains('isEmpty')).length, me: seats.filter((node) => node.classList.contains('isMe')).length,
      names: seats.filter((node) => !node.classList.contains('isEmpty')).map((node) => node.querySelector('b')?.textContent), notice: document.querySelector('.netplayMatchNotice')?.textContent || '' }
  })()`)
  check('lobby-quick-match-joins-java-room', matched.occupied === 2 && matched.me === 1 && matched.names.includes('MatchHost') && matched.notice.includes('匹配成功'), matched)
  await shot('lobby-matching')

  // Leave it; closing the external room should remove it from the live directory.
  await clickButton('离开房间')
  await sleep(300)
  btHost.client.close(); streamHost.client.close()
  await waitFor(`![...document.querySelectorAll('.netplayRoom')].some((node) => node.textContent.includes('match-open') || node.textContent.includes(${JSON.stringify(streamCode)}))`, 'closed rooms removed from directory', 150)

  // Java quick match with no available room creates a public waiting room that others can find.
  await setInput('.netplayMatchQuery input', '')
  await waitFor(`!document.querySelector('.netplayMatchPreview') || document.querySelector('.netplayMatchPreview.is-empty')`, 'the empty-match preview', 100)
  await clickButton('快速匹配')
  await waitFor(`document.querySelector('.netplayReadyCard') && document.querySelector('.netplayMatchNotice')?.textContent.includes('已创建并进入公开房间')`, 'auto-created public java room', 150)
  const createdRoom = await evaluate(`document.querySelector('.netplayReadyCard strong, .netplayReadyCard .uiText--title')?.textContent.replace(/^房间\\s*/, '') || ''`)
  await waitFor(`[...document.querySelectorAll('.netplayRoom')].some((node) => node.textContent.includes(${JSON.stringify(createdRoom)}) || node.textContent.includes('volk') || node.textContent.includes('lisa'))`, 'created public room in the live list', 150)
  const createdListed = await evaluate(`(() => {
    const card = document.querySelector('.netplayReadyCard')
    const title = card?.textContent || ''
    const room = [...document.querySelectorAll('.netplayRoom')].find((node) => title.includes(node.querySelector('.netplayRoomTitle b')?.textContent || '\\u0000'))
    return { title, listed: Boolean(room), seats: card?.querySelectorAll('.netplaySeat').length || 0, isEmpty: card ? Boolean(card.querySelector('.netplaySeat.isMe')) : false }
  })()`)
  check('lobby-quick-match-creates-public-waiting-room', createdListed.listed && createdListed.seats === 8 && createdListed.isEmpty, createdListed)
  await clickButton('离开房间')
  await sleep(300)

  // Mobile: the sixth tab still fits with no horizontal overflow.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await navigate('#/netplay')
  await waitFor(`document.querySelector('.netplayLobby .netplayHero')`, 'the mobile lobby', 150)
  await sleep(300)
  const mobileLobby = await evaluate(`(() => {
    const nav = document.querySelector('.bplusNav')
    const active = nav?.querySelector('.bplusNavItem.isActive')
    const rect = nav?.getBoundingClientRect()
    return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth, navItems: nav?.querySelectorAll('.bplusNavItem:not(.bplusNavExtra)').length || 0,
      active: active?.getAttribute('aria-label') || '', navInside: rect ? rect.left >= -1 && rect.right <= innerWidth + 1 : false }
  })()`)
  check('lobby-mobile-tab-no-overflow', mobileLobby.scrollWidth <= mobileLobby.width + 1 && mobileLobby.navItems === 6 && mobileLobby.active === '联机大厅' && mobileLobby.navInside, mobileLobby)
  await shot('lobby-phone')

  // --- Classic console: keypad style selection + refresh guard ---
  await navigate('#/library/nes')
  await waitFor(`[...document.querySelectorAll('.card')].some((node) => node.textContent.includes('输入与存档测试'))`, 'the NES test card')
  await evaluate(`(() => { const card = [...document.querySelectorAll('.card')].find((node) => node.textContent.includes('输入与存档测试')); (card.querySelector('button') || card).click(); return true })()`)
  await waitFor(`[...document.querySelectorAll('button')].some((node) => node.textContent.trim() === '启动')`, 'the NES game menu', 100)
  await evaluate(`[...document.querySelectorAll('button')].find((node) => node.textContent.trim() === '启动')?.click(); true`)
  await waitFor(`document.querySelector('.libretroStage[data-status="ready"]')`, 'the NES runner ready', 400)
  await sleep(1200)

  const textPreset = await evaluate(`(() => {
    const frame = document.querySelector('iframe.libretroFrame')
    return Boolean(frame?.contentDocument?.querySelector('#game canvas')) && window.__XIAOCHAO_INPUT_CONTROLLER__?.family === 'libretro'
  })()`)
  check('libretro-ready-before-refresh-tests', textPreset, undefined)

  // Open settings → keypad style menu and verify the four console pads are grouped options.
  await evaluate(`document.querySelector('.runtimeToolbar [aria-label="设置"]')?.click(); true`)
  await waitFor(`document.querySelector('.runtimeSheetPanel[data-open="true"]')`, 'the settings sheet', 120)
  await sleep(400)
  await evaluate(`document.querySelector('.runtimeSheet .schemeEntry')?.click(); true`)
  await waitFor(`document.querySelector('.runtimeSheet button[aria-label="键盘样式"]')`, 'the scheme detail page with keypad fields', 120)
  await sleep(200)
  const styleButton = await evaluate(`(() => {
    const button = document.querySelector('.runtimeSheet button[aria-label="键盘样式"]')
    if (!button) return null
    button.click()
    return button.textContent.trim()
  })()`)
  await sleep(500)
  const styleMenu = await evaluate(`(() => {
    const menu = document.querySelector('.choiceMenu, .selectPopover')
    const text = menu?.textContent || ''
    const categories = [...document.querySelectorAll('.choiceCategory h3, .selectPopover .pickerGroupTitle, .selectPopover [role="group"]')].map((node) => node.textContent.trim())
    const labels = [...document.querySelectorAll('.choiceMenu .adm-radio, .selectPopover [role="option"], .choiceMenu label, .choicePopover button')].map((node) => node.textContent.trim())
    return { hasMenu: Boolean(menu), text, categories, labels }
  })()`)
  check('libretro-console-keypad-options-listed', Boolean(styleButton) && /红白机手柄/.test(styleMenu.text) && /GB \/ GBC 掌机手柄/.test(styleMenu.text) && /GBA 掌机手柄/.test(styleMenu.text) && /六键经典手柄/.test(styleMenu.text) && styleMenu.categories.some((text) => text.includes('经典主机手柄')), { styleButton, categories: styleMenu.categories, options: styleMenu.labels.slice(0, 12) })
  const picked = await evaluate(`(() => {
    const option = [...document.querySelectorAll('.adm-radio, [role="option"], label, button')].find((node) => node.textContent.trim() === '红白机手柄')
    if (!option) return false
    const target = option.closest('.adm-radio, [role="option"], label, button') || option
    target.click()
    return true
  })()`)
  await waitFor(`document.querySelector('.libretroStage')?.dataset.keypadStyle === 'retro-nes'`, 'the NES keypad style applied', 100)
  check('libretro-selects-nes-keypad', picked && await evaluate(`(() => { const pieces = document.querySelectorAll('.keypadFloat, .flashKeypad'); return pieces.length > 0 })()`), await evaluate(`document.querySelector('.libretroStage')?.dataset.keypadStyle || ''`))
  // Close the settings sheet if it is still open so the game receives input and refresh shortcuts.
  await evaluate(`document.querySelector('.runtimeSheetPanel[data-open="true"] .runtimeSheetHeader button')?.click(); true`)
  await waitFor(`!document.querySelector('.runtimeSheetPanel[data-open="true"]')`, 'settings sheet closed', 100)
  await sleep(500)

  // The beforeunload guard is installed while the player is mounted.
  const guarded = await evaluate(`(() => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })()`)
  check('player-installs-unload-guard', guarded, undefined)

  // F5 opens the in-app confirmation; cancel keeps the same runner alive. Wait for the core to advance a few frames
  // before sampling so a slow software-rendered first frame cannot be mistaken for a reload.
  await waitFor(`(document.querySelector('iframe.libretroFrame')?.contentWindow?.EJS_emulator?.gameManager?.getFrameNum?.() || 0) > 4`, 'the core frames to advance before the F5 test', 200)
  const beforeFrame = await evaluate(`document.querySelector('iframe.libretroFrame')?.contentWindow?.EJS_emulator?.gameManager?.getFrameNum?.() || 0`)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'F5', code: 'F5', windowsVirtualKeyCode: 116, nativeVirtualKeyCode: 116 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F5', code: 'F5', windowsVirtualKeyCode: 116, nativeVirtualKeyCode: 116 })
  await waitFor(`document.querySelector('[aria-label="刷新当前游戏？"]')`, 'the refresh confirmation', 100)
  const refreshDialog = await evaluate(`document.querySelector('[aria-label="刷新当前游戏？"]')?.textContent || ''`)
  await clickButton('继续游戏')
  await waitFor(`!document.querySelector('[aria-label="刷新当前游戏？"]')`, 'refresh confirmation closed', 100)
  await sleep(500)
  const afterCancelFrame = await evaluate(`document.querySelector('iframe.libretroFrame')?.contentWindow?.EJS_emulator?.gameManager?.getFrameNum?.() || 0`)
  check('player-f5-confirmation-cancel-keeps-game', refreshDialog.includes('刷新会重置模拟器') && afterCancelFrame > beforeFrame, { beforeFrame, afterCancelFrame })

  // Confirm refresh: page reloads, the game comes back ready and its frames advance (not a frozen black screen).
  await sleep(900)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'F5', code: 'F5', windowsVirtualKeyCode: 116, nativeVirtualKeyCode: 116 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F5', code: 'F5', windowsVirtualKeyCode: 116, nativeVirtualKeyCode: 116 })
  await waitFor(`document.querySelector('[aria-label="刷新当前游戏？"]')`, 'the second refresh confirmation', 100)
  await clickButton('刷新').catch(() => null)
  await sleep(800)
  await waitFor(`document.querySelector('.libretroStage[data-status="ready"]') && location.hash.startsWith('#/play/libretro/')`, 'the game after an in-app refresh', 500)
  await sleep(1800)
  const afterRefresh = await evaluate(`(async () => {
    const frame = document.querySelector('iframe.libretroFrame')
    const em = frame?.contentWindow?.EJS_emulator
    const first = Number(em?.gameManager?.getFrameNum?.()) || 0
    await new Promise((resolve) => setTimeout(resolve, 700))
    const second = Number(frame?.contentWindow?.EJS_emulator?.gameManager?.getFrameNum?.()) || 0
    return { ready: document.querySelector('.libretroStage')?.dataset.status === 'ready', failed: Boolean(document.querySelector('.runtimeFailure')), hasCanvas: Boolean(frame?.contentDocument?.querySelector('#game canvas')), first, second, style: document.querySelector('.libretroStage')?.dataset.keypadStyle || '' }
  })()`)
  check('player-refresh-recovers-running-console-game', afterRefresh.ready && !afterRefresh.failed && afterRefresh.hasCanvas && afterRefresh.second > afterRefresh.first && afterRefresh.style === 'retro-nes', afterRefresh)
  await shot('libretro-retro-nes-after-refresh')

  const unexpected = errors.filter((text) => !/Failed to load emulator\.min\.(js|css)|status of (404|503)/.test(text))
  check('no-unexpected-browser-errors', unexpected.length === 0, unexpected.slice(0, 6))
} catch (error) {
  console.error('VERIFY FAILED', error)
  check('script-completed', false, String(error?.message || error))
} finally {
  for (const client of externalSockets) { try { client.close() } catch {} }
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM')
  try { fs.rmSync(PROFILE, { recursive: true, force: true }) } catch {}
  const failed = results.filter((item) => !item.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
}

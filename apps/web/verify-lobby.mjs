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
  const streamHost = externalSocket('/__play?mode=create&name=StreamHost', [{ t: 'auth', pass: '', gameId: 'gold-miner.swf' }])
  const streamHi = await streamHost.next((message) => message.t === 'hi')
  const streamCode = String(streamHi.room)
  const localUuid = '550e8400-e29b-41d4-a716-446655440000'
  const localHost = externalSocket('/__play?mode=create&name=LocalHost', [{ t: 'auth', pass: '', gameId: localUuid, gameName: '本机小游戏' }])
  const localHi = await localHost.next((message) => message.t === 'hi')
  const localCode = String(localHi.room)

  await navigate('#/netplay')
  await waitFor(`document.querySelector('.netplayLobby') && document.querySelector('.nlLive')?.textContent.includes('实时更新')`, 'the live lobby tab', 200)
  const navState = await evaluate(`(() => {
    const nav = document.querySelector('.bplusNav')
    const items = nav ? [...nav.querySelectorAll('.bplusNavItem:not(.bplusNavExtra)')].map((node) => ({ label: node.getAttribute('aria-label'), active: node.classList.contains('isActive') })) : []
    return { items: items.length, active: items.find((item) => item.active)?.label || '', subPage: Boolean(document.querySelector('.subPage')), hasSubpage: document.querySelector('.appShell')?.classList.contains('has-subpage') }
  })()`)
  check('lobby-is-top-level-nav-tab', navState.items === 6 && navState.active === '联机大厅' && !navState.subPage && !navState.hasSubpage, navState)

  await waitFor(`document.querySelectorAll('.nlRoomCard').length === 2`, 'the shared-control rooms from /__lobby', 200)
  const roomCards = await evaluate(`[...document.querySelectorAll('.nlRoomCard')].map((node) => node.textContent.replace(/\\s+/g, ' ').trim())`)
  const lobbyCopy = await evaluate(`document.querySelector('.netplayLobby')?.textContent || ''`)
  check('lobby-lists-shared-control-rooms-only', roomCards.some((text) => text.includes(streamCode) && text.includes('黄金矿工')) && roomCards.some((text) => text.includes(localCode) && text.includes('本机小游戏')) && !roomCards.join(' ').includes(localUuid) && !roomCards.some((text) => text.includes('match-open')) && !/蓝牙|共享控制/.test(lobbyCopy), roomCards)
  await shot('lobby-desktop')

  await setInput('.nlSearchBox input', '本机小游戏')
  await waitFor(`document.querySelectorAll('.nlRoomCard').length === 1 && document.querySelector('.nlRoomCard')?.textContent.includes('本机小游戏')`, 'the named local-game room filtered by search', 100)
  check('lobby-local-room-searchable-by-name', await evaluate(`document.querySelector('.nlRoomCard')?.textContent.includes(${JSON.stringify(localCode)})`), localCode)
  await setInput('.nlSearchBox input', '')
  await waitFor(`document.querySelectorAll('.nlRoomCard').length === 2`, 'both rooms restored after clearing search', 100)

  // Search games/rooms; no result state and clearing restore the shelf.
  await setInput('.nlSearchBox input', '不存在zzz')
  await waitFor(`document.querySelector('.nlSearchEmpty')`, 'empty search state', 100)
  await evaluate(`[...document.querySelectorAll('.nlSearchEmpty button')].find((node) => node.textContent.includes('清空搜索'))?.click(); true`)
  await waitFor(`document.querySelectorAll('.nlRoomCard').length === 2 && document.querySelectorAll('.nlGameCard').length >= 1`, 'rooms and games after clearing search', 100)
  await setInput('.nlSearchBox input', '黄金')
  await waitFor(`document.querySelectorAll('.nlResultRow').length === 1 && document.querySelector('.nlResultRow')?.textContent.includes('黄金矿工')`, 'game search result row', 100)
  const searchState = await evaluate(`({ rooms: document.querySelectorAll('.nlRoomCard').length, rows: document.querySelectorAll('.nlResultRow').length, shelf: document.querySelectorAll('.nlGameCard').length })`)
  check('lobby-search-games-and-rooms', searchState.rooms === 1 && searchState.rows === 1 && searchState.shelf === 0, searchState)
  await evaluate(`document.querySelector('.nlSearchClear')?.click(); true`)
  await waitFor(`document.querySelectorAll('.nlGameCard').length >= 3`, 'the horizontal game shelf restored', 100)

  // Platform tab filters the horizontal shelf, not the live room list.
  const platformTabs = await evaluate(`[...document.querySelectorAll('.nlTabs .uiChip')].map((node) => node.textContent.trim())`)
  await evaluate(`[...document.querySelectorAll('.nlTabs .uiChip')].find((node) => node.textContent.trim() === 'FLASH')?.click(); true`)
  await waitFor(`document.querySelectorAll('.nlGameCard').length >= 3 && [...document.querySelectorAll('.nlGameCard')].every((node) => node.textContent.includes('FLASH'))`, 'the FLASH platform shelf', 100)
  check('lobby-platform-tabs', platformTabs.includes('全部') && platformTabs.includes('FLASH') && platformTabs.includes('FC') && await evaluate(`document.querySelectorAll('.nlRoomCard').length === 2`), platformTabs)
  await evaluate(`[...document.querySelectorAll('.nlTabs .uiChip')].find((node) => node.textContent.trim() === '全部')?.click(); true`)
  await waitFor(`document.querySelectorAll('.nlGameCard').length >= 3`, 'all games restored', 100)

  // Room card join opens the existing shared-room join page prefilled with the code.
  await evaluate(`[...document.querySelectorAll('.nlRoomCard')].find((node) => node.textContent.includes(${JSON.stringify(streamCode)}))?.querySelector('.nlJoin')?.click(); true`)
  await waitFor(`location.hash.startsWith('#/flash-room') && location.hash.includes(${JSON.stringify(streamCode)})`, 'room join opens /flash-room', 100)
  await waitFor(`document.querySelector('.settingsPage input[placeholder="六位房间号"]')?.value === ${JSON.stringify(streamCode)}`, 'the room code prefilled', 100)
  check('lobby-room-join-opens-shared-room', await evaluate(`document.querySelector('.settingsPage input[placeholder="六位房间号"]')?.value === ${JSON.stringify(streamCode)}`), streamCode)

  // Game detail sheet lists its live room and can open the shared join flow.
  await navigate('#/netplay')
  await waitFor(`document.querySelectorAll('.nlGameCard').length >= 3`, 'lobby games after returning', 200)
  await evaluate(`[...document.querySelectorAll('.nlGameCard')].find((node) => node.textContent.includes('黄金矿工'))?.click(); true`)
  await waitFor(`document.querySelector('.optionSheet .nlGameHeroText h3')?.textContent === '黄金矿工'`, 'the game detail sheet', 100)
  const gameSheet = await evaluate(`({ rooms: document.querySelectorAll('.optionSheet .nlRoomRow').length, create: [...document.querySelectorAll('.optionSheet button')].some((node) => node.textContent.includes('用这个游戏创建房间')) })`)
  check('lobby-game-sheet-shows-rooms', gameSheet.rooms === 1 && gameSheet.create, gameSheet)
  await evaluate(`document.querySelector('.optionSheet .nlRoomRow .nlJoin')?.click(); true`)
  await waitFor(`location.hash.startsWith('#/flash-room') && location.hash.includes(${JSON.stringify(streamCode)})`, 'game sheet join opens /flash-room', 100)

  // Create room sheet: searchable game picker → selected game → start game.
  await navigate('#/netplay')
  await waitFor(`document.querySelectorAll('.nlGameCard').length >= 3`, 'lobby games for create flow', 200)
  await evaluate(`document.querySelector('.nlSearchRow .nlPrimary')?.click(); true`)
  await waitFor(`document.querySelector('.optionSheet .nlPickSearch input')`, 'the create room game picker', 100)
  await setInput('.optionSheet .nlPickSearch input', '黄金')
  await waitFor(`document.querySelectorAll('.optionSheet .nlPickRow').length === 1`, 'the filtered game picker', 100)
  await evaluate(`document.querySelector('.optionSheet .nlPickRow')?.click(); true`)
  await waitFor(`document.querySelector('.optionSheet .nlSelectedText b')?.textContent === '黄金矿工'`, 'the selected game summary', 100)
  const createSheet = await evaluate(`({ hint: document.querySelector('.optionSheet .nlStatusNote')?.textContent || '', start: [...document.querySelectorAll('.optionSheet button')].find((node) => node.textContent.trim() === '开始游戏并创建房间')?.textContent || '' })`)
  check('lobby-create-sheet-searches-games', createSheet.hint.includes('共享') && createSheet.start === '开始游戏并创建房间', createSheet)
  await evaluate(`[...document.querySelectorAll('.optionSheet button')].find((node) => node.textContent.trim() === '开始游戏并创建房间')?.click(); true`)
  await waitFor(`location.hash.startsWith('#/play/flash/') && location.hash.includes('gold-miner')`, 'starting the selected game from the create sheet', 200)
  check('lobby-create-sheet-starts-game', await evaluate(`location.hash.includes('gold-miner')`), await evaluate(`location.hash`))
  await waitFor(`document.querySelector('.runtimeToolbarToggle')`, 'the runtime toolbar after create flow', 150)
  await evaluate(`(() => { const back = document.querySelector('.runtimeToolbarBack'); if (back) back.click(); else document.querySelector('.runtimeToolbarToggle')?.click(); return true })()`)
  await waitFor(`document.querySelector('.runtimeToolbarBack')`, 'the expanded runtime toolbar back button', 150)
  await evaluate(`document.querySelector('.runtimeToolbarBack')?.click(); true`)
  await waitFor(`document.querySelector('[aria-label="退出当前游戏？"]')`, 'the exit-game confirmation after create flow', 150)
  await evaluate(`[...document.querySelectorAll('[aria-label="退出当前游戏？"] button')].find((node) => node.textContent.trim() === '退出游戏')?.click(); true`)
  await waitFor(`!location.hash.startsWith('#/play/')`, 'leaving the started game', 200)

  // Enter room number sheet opens the shared-room join page.
  await navigate('#/netplay')
  await waitFor(`document.querySelectorAll('.nlRoomCard').length === 2 && document.querySelectorAll('.nlGameCard').length >= 3`, 'lobby after starting a game', 200)
  await evaluate(`[...document.querySelectorAll('.nlSearchRow button')].find((node) => node.textContent.trim() === '输入房间号')?.click(); true`)
  await waitFor(`document.querySelector('.optionSheet input.mono')`, 'the room-number sheet', 100)
  await setInput('.optionSheet input.mono', streamCode)
  await evaluate(`[...document.querySelectorAll('.optionSheet button')].find((node) => node.textContent.trim() === '加入共享控制房间')?.click(); true`)
  await waitFor(`location.hash.startsWith('#/flash-room') && location.hash.includes(${JSON.stringify(streamCode)})`, 'room-number sheet opens /flash-room', 100)
  check('lobby-room-code-opens-shared-room', await evaluate(`location.hash.includes(${JSON.stringify(streamCode)})`), streamCode)

  // Closing the external rooms removes them and shows the empty state.
  btHost.client.close(); streamHost.client.close(); localHost.client.close()
  await navigate('#/netplay')
  await waitFor(`document.querySelector('.nlEmpty')?.textContent.includes('现在还没有公开房间')`, 'empty lobby state', 150)
  const emptyState = await evaluate(`({ empty: document.querySelector('.nlEmpty')?.textContent || '', rooms: document.querySelectorAll('.nlRoomCard').length, games: document.querySelectorAll('.nlGameCard').length })`)
  check('lobby-empty-state-keeps-game-shelf', emptyState.rooms === 0 && emptyState.games >= 3 && emptyState.empty.includes('创建房间'), emptyState)

  // Mobile: the sixth tab still fits with no horizontal overflow.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await navigate('#/netplay')
  await waitFor(`document.querySelector('.nlSearchBox')`, 'the mobile lobby', 150)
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

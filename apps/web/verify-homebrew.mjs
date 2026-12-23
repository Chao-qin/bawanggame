/* Browser check for the classic-console store channel, local ROM import, playback and save isolation.
 * Start the Node server first (port 8080 by default):
 *   PORT=8080 pnpm --filter @xiaochao/server start
 *   pnpm verify:homebrew
 * Optional env: VERIFY_BASE_URL, VERIFY_CHROME, VERIFY_SCREENSHOTS, VERIFY_MINIGB=0 to skip the live store download.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getLayout } from './src/keyboard/layouts.js'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9357)
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:8080/'
const SHOTS = process.env.VERIFY_SCREENSHOTS || ''
const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const NES_FIXTURE = `${ROOT}/games/libretro/input-save-demo.nes`
const PROFILE = `/tmp/xiaochao-homebrew-${process.pid}`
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
const badResponses = []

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
  // A unique query forces a full document load, so the previous game route and its exit blocker are gone.
  const url = new URL(hash, BASE_URL)
  url.searchParams.set('verify', String(++navigationCount))
  await send('Page.navigate', { url: url.toString() })
  await waitFor(`document.getElementById('root')?.childElementCount > 0 && location.hash === ${JSON.stringify(hash)}`, `the app at ${hash}`)
  await sleep(700)
}

async function clickCard(title) {
  return evaluate(`(() => {
    const card = [...document.querySelectorAll('.card, .storeCard')].find((node) => node.textContent.includes(${JSON.stringify(title)}))
    if (!card) return false
    if (card.tagName === 'BUTTON') card.click()
    else card.querySelector('button')?.click() || card.click()
    return true
  })()`)
}

async function clickButton(text) {
  return evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === ${JSON.stringify(text)})
    if (!button) return false
    button.click()
    return true
  })()`)
}

async function startCard(title) {
  await waitFor(`[...document.querySelectorAll('.card')].some((node) => node.textContent.includes(${JSON.stringify(title)}))`, `card ${title}`)
  check(`card-${title}-visible`, await clickCard(title), { title })
  await waitFor(`document.querySelector('.gameMenu') || [...document.querySelectorAll('button')].some((node) => node.textContent.trim() === '启动')`, `game menu ${title}`)
  await sleep(250)
  check(`start-${title}-clicked`, await clickButton('启动'), { title })
}

async function waitForRunner() {
  for (let attempt = 0; attempt < 600; attempt += 1) {
    const state = await evaluate(`(() => {
      const frame = document.querySelector('iframe.libretroFrame')
      return { ready: Boolean(document.querySelector('.libretroStage[data-status="ready"]') && frame), failed: document.querySelector('.libretroStage')?.dataset.status === 'failed',
        frameText: frame?.contentDocument?.body?.innerText?.slice(0, 300) || '', error: frame?.contentDocument?.querySelector('.ejs_error_text')?.textContent || '' }
    })()`)
    if (state.ready) { await sleep(600); return }
    if (state.failed) throw new Error(`libretro runner failed: ${JSON.stringify(state)}`)
    await sleep(100)
  }
  throw new Error('timeout waiting for libretro runner ready')
}

async function pressA(count = 1) {
  await evaluate(`(async () => {
    const frame = document.querySelector('iframe.libretroFrame')
    const manager = frame.contentWindow.EJS_emulator.gameManager
    for (let i = 0; i < ${count}; i += 1) {
      manager.simulateInput(0, 8, 1)
      await new Promise((resolve) => setTimeout(resolve, 150))
      manager.simulateInput(0, 8, 0)
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  })()`)
}

async function waitForSave(key, expectedFirstByte) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = await evaluate(`(() => {
      const raw = localStorage.getItem(${JSON.stringify(key)})
      if (!raw) return { value: null, firstByte: null }
      try { return { value: raw, firstByte: atob(raw).charCodeAt(0) } } catch { return { value: raw, firstByte: null } }
    })()`)
    if (value?.value && (expectedFirstByte === undefined || value.firstByte === expectedFirstByte)) return value.value
    await sleep(150)
  }
  return null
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
    // A full navigation while a game is running hits the player's beforeunload guard; accept only that dialog for the
    // test's own route changes. Any unexpected alert/confirm is recorded instead of silently passing.
    if (message.method === 'Page.javascriptDialogOpening') {
      const expected = message.params?.type === 'beforeunload'
      if (!expected) errors.push(`unexpected dialog: ${message.params?.type} ${message.params?.message || ''}`)
      ws.send(JSON.stringify({ id: ++nextId, method: 'Page.handleJavaScriptDialog', params: { accept: expected } }))
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails?.text || message.params.exceptionDetails?.exception?.description || 'exception')
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(`console.error: ${message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ')}`)
    }
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') errors.push(message.params.entry.text)
    if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) badResponses.push(`${message.params.response.status} ${message.params.response.url}`)
    const entry = message.id && pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    clearTimeout(entry.timer)
    if (message.error) entry.reject(new Error(message.error.message))
    else entry.resolve(message.result)
  }
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Network.enable')
  await send('Page.enable')
  await send('DOM.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })

  const liveStore = process.env.VERIFY_MINIGB !== '0'
  if (liveStore) {
    await navigate('#/discover?store=gb')
    await waitFor(`document.querySelector('.bplusDiscoverSlide:not([aria-hidden="true"]) .storePage')`, 'the GB homebrew store')
    check('store-has-no-inline-search', await evaluate(`!document.querySelector('.homebrewSearchForm') && !document.querySelector('.homebrewSearchInput') && !document.querySelector('.storePage .storeSearchEntry') && !document.querySelector('.storeStickySearch')`), undefined)
    check('store-source-note-removed', await evaluate(`!document.querySelector('.bplusDiscoverSlide:not([aria-hidden="true"]) .storeIntroText')`), undefined)
    const headerSearch = await evaluate(`(() => {
      const button = document.querySelector('.bplusGlobalSearch')
      if (!button) return null
      const rect = button.getBoundingClientRect()
      return { width: rect.width, height: rect.height, text: getComputedStyle(document.querySelector('.bplusGlobalSearchText')).display, label: button.getAttribute('aria-label') }
    })()`)
    check('header-global-search-desktop', headerSearch?.label === '搜索游戏' && headerSearch.width > 200 && headerSearch.text !== 'none' && headerSearch.height >= 44, headerSearch)
    check('header-search-opens-global-search', await evaluate(`(() => { document.querySelector('.bplusGlobalSearch')?.click(); return true })()`), undefined)
    await waitFor(`location.hash === '#/search' && document.querySelector('.bplusSearchField input')`, 'the global search page')
    await evaluate(`(() => {
      const input = document.querySelector('.bplusSearchField input')
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, 'pocket')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await waitFor(`(() => {
      const row = [...document.querySelectorAll('.searchStoreRow')].find((node) => node.textContent.includes('GB 商城'))
      return Boolean(row && row.textContent.includes('Pocket Dragster'))
    })()`, 'the GB store row in global search', 300)
    check('global-search-finds-homebrew-store', await evaluate(`[...document.querySelectorAll('.searchStoreRow')].some((node) => node.textContent.includes('GB 商城') && node.textContent.includes('Pocket Dragster'))`), undefined)
    check('global-search-opens-gb-store', await evaluate(`(() => {
      const row = [...document.querySelectorAll('.searchStoreRow')].find((node) => node.textContent.includes('GB 商城'))
      row?.click()
      return Boolean(row)
    })()`), undefined)
    await waitFor(`location.hash === '#/discover?store=gb' && [...document.querySelectorAll('.storeCard .storeInfoTitle')].some((node) => node.textContent.trim() === 'Pocket Dragster')`, 'the searched store card', 300)
    await waitFor(`document.querySelector('.storeQuery')?.textContent.includes('pocket')`, 'the applied store query chip')
    check('store-search-results', await evaluate(`[...document.querySelectorAll('.storeCard .storeInfoTitle')].some((node) => node.textContent.trim() === 'Pocket Dragster')`), undefined)
    check('store-applied-query-chip', await evaluate(`document.querySelector('.storeQuery')?.textContent.includes('pocket')`), undefined)
    check('store-card-license', await evaluate(`[...document.querySelectorAll('.storeCard')].some((node) => node.textContent.includes('Pocket Dragster') && node.textContent.includes('GPL-3.0-only'))`), undefined)
    const clicked = await evaluate(`(() => {
      const card = [...document.querySelectorAll('.storeCard')].find((node) => node.querySelector('.storeInfoTitle')?.textContent.trim() === 'Pocket Dragster')
      card?.querySelector('button.downloadButton')?.click()
      return Boolean(card)
    })()`)
    check('store-download-clicked', clicked, undefined)
    await waitFor(`document.querySelector('.noticeToast')?.textContent.includes('已加入「Pocket Dragster」')`, 'the download success toast', 600)
    check('store-download-uses-toast', await evaluate(`Boolean(document.querySelector('.noticeToast')?.textContent.includes('已加入「Pocket Dragster」')) && !document.querySelector('.bplusDiscoverSlide:not([aria-hidden="true"]) .listBanner-success')`), undefined)
    await waitFor(`(() => {
      const card = [...document.querySelectorAll('.storeCard')].find((node) => node.querySelector('.storeInfoTitle')?.textContent.trim() === 'Pocket Dragster')
      return card?.querySelector('button.storeCardStartOverlay')?.getAttribute('aria-label')?.startsWith('启动')
    })()`, 'the downloaded store card to become startable', 600)
    const record = await evaluate(`new Promise((resolve, reject) => {
      const request = indexedDB.open('rom-local')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction('roms', 'readonly')
        const get = tx.objectStore('roms').getAll()
        get.onsuccess = () => resolve(get.result.map((item) => ({ id: item.id, slug: item.slug, file: item.filename, system: item.system, core: item.core, size: item.size, source: item.source, dedupeKey: item.dedupeKey })))
        get.onerror = () => reject(get.error)
      }
    })`)
    const downloaded = (record || []).find((item) => item.slug === 'pocket-dragster')
    check('store-download-saved-to-library', downloaded?.system === 'gb' && downloaded?.core === 'mgba' && downloaded?.size === 32768 && downloaded?.source === 'homebrew', downloaded)
    await evaluate(`(() => {
      const card = [...document.querySelectorAll('.storeCard')].find((node) => node.querySelector('.storeInfoTitle')?.textContent.trim() === 'Pocket Dragster')
      card?.querySelector('button.storeCardStartOverlay')?.click()
      return true
    })()`)
    await waitFor(`location.hash.startsWith('#/play/libretro/') && location.hash.includes('local=1')`, 'the installed store card to start directly', 200)
    check('store-installed-card-starts-directly', await evaluate(`location.hash.startsWith('#/play/libretro/') && location.hash.includes('local=1')`), await evaluate(`location.hash`))
    await waitForRunner()
    const info = await evaluate(`(() => {
      const frame = document.querySelector('iframe.libretroFrame')
      return { src: frame.src, core: frame.contentWindow.EJS_core, blob: String(frame.contentWindow.EJS_gameUrl).startsWith('blob:'), canvas: Boolean(frame.contentDocument.querySelector('#game canvas')) }
    })()`)
    check('store-rom-runs-with-mgba', info.core === 'mgba' && info.blob && info.canvas && info.src.includes(`key=local%3A`) && info.src.includes('system=gb'), info)
    await shot('gb-store-game')
    await navigate('#/library/gb')
    await waitFor(`[...document.querySelectorAll('.card')].some((node) => node.textContent.includes('Pocket Dragster'))`, 'the downloaded game in the GB library')
    check('store-game-in-library', await evaluate(`[...document.querySelectorAll('.card')].some((node) => node.textContent.includes('Pocket Dragster') && node.textContent.includes('本机已安装'))`), undefined)
  }

  // Import the self-built NES cartridge into the local NES library.
  await navigate('#/library/nes')
  await waitFor(`document.querySelector('.library input[type=file]')`, 'the library file picker')
  const { root } = await send('DOM.getDocument')
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '.library input[type=file]' })
  await send('DOM.setFileInputFiles', { nodeId, files: [NES_FIXTURE] })
  await waitFor(`document.querySelector('.noticeToast')?.textContent.includes('已导入 1 款')`, 'the import success toast')
  check('library-import-success-uses-toast', await evaluate(`!document.querySelector('.library .listBanner-success')`), undefined)
  await waitFor(`[...document.querySelectorAll('.card')].some((node) => node.textContent.includes('input-save-demo'))`, 'the imported NES game')
  const imported = await evaluate(`new Promise((resolve, reject) => {
    const request = indexedDB.open('rom-local')
    request.onsuccess = () => {
      const get = request.result.transaction('roms', 'readonly').objectStore('roms').getAll()
      get.onsuccess = () => resolve(get.result.map((item) => ({ id: item.id, filename: item.filename, system: item.system, core: item.core, source: item.source, size: item.size })))
      get.onerror = () => reject(get.error)
    }
    request.onerror = () => reject(request.error)
  })`)
  const localNes = (imported || []).find((item) => item.source === 'file' && item.filename === 'input-save-demo.nes')
  check('local-rom-import-saved', localNes?.system === 'nes' && localNes?.core === 'fceumm' && localNes?.size === 16400, localNes)
  await startCard('input-save-demo')
  await waitForRunner()
  const localInfo = await evaluate(`(() => {
    const frame = document.querySelector('iframe.libretroFrame')
    return { src: frame.src, core: frame.contentWindow.EJS_core, blob: String(frame.contentWindow.EJS_gameUrl).startsWith('blob:'), canvas: Boolean(frame.contentDocument.querySelector('#game canvas')) }
  })()`)
  check('local-rom-runs-with-fceumm', localInfo.core === 'nes' && localInfo.blob && localInfo.canvas && localInfo.src.includes(`key=local%3A${localNes.id}`) && localInfo.src.includes('system=nes'), localInfo)
  await pressA(2)
  const localSave = await waitForSave(`xiaochao.libretro.sram.local:${localNes.id}`, 2)
  check('local-rom-save-written-under-local-key', Boolean(localSave) && !(await evaluate(`localStorage.getItem('xiaochao.libretro.sram.input-save-demo.nes')`)), { key: `xiaochao.libretro.sram.local:${localNes.id}`, bytes: localSave?.length || 0 })
  await shot('nes-local-import')

  // The bundled server NES cartridge has the same file name but keeps the legacy catalogue save key.
  await navigate('#/library/nes')
  await startCard('输入与存档测试')
  await waitForRunner()
  const bundledSrc = await evaluate(`document.querySelector('iframe.libretroFrame').src`)
  check('bundled-rom-keeps-catalogue-source', bundledSrc.endsWith('/libretro-runner.html?game=input-save-demo.nes'), { src: bundledSrc })
  await pressA(1)
  const bundledSave = await waitForSave('xiaochao.libretro.sram.input-save-demo.nes', 1)
  const localAfter = await evaluate(`localStorage.getItem(${JSON.stringify(`xiaochao.libretro.sram.local:${localNes.id}`)})`)
  check('bundled-and-local-saves-are-isolated', Boolean(bundledSave) && localAfter === localSave && Buffer.from(bundledSave, 'base64')[0] === 1 && Buffer.from(localSave, 'base64')[0] === 2,
    { bundledFirstByte: bundledSave ? Buffer.from(bundledSave, 'base64')[0] : null, localFirstByte: localSave ? Buffer.from(localSave, 'base64')[0] : null })
  await shot('nes-bundled-save')

  // Every classic system boots its own core in the browser.
  for (const [tab, title, core] of [['gb', 'Acid2 显示测试', 'mgba'], ['gbc', 'Acid2 彩色显示测试', 'mgba'], ['gba', 'Stripes 显示测试', 'mgba']]) {
    await navigate(`#/library/${tab}`)
    await startCard(title)
    await waitForRunner()
    const detail = await evaluate(`(() => { const frame = document.querySelector('iframe.libretroFrame'); return { core: frame.contentWindow.EJS_core, canvas: Boolean(frame.contentDocument.querySelector('#game canvas')) } })()`)
    check(`platform-${tab}-boots-${core}`, detail.core === core && detail.canvas, detail)
  }

  // All discover tabs share the store page shell and masonry cards; switching back to a visited tab is immediate.
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
  await navigate('#/discover?store=html5')
  await waitFor(`document.querySelector('.bplusDiscoverSlide:not([aria-hidden="true"]) .storePage .storeCard')`, 'the unified HTML5 store card', 300)
  const unified = await evaluate(`(() => {
    const slide = document.querySelector('.bplusDiscoverSlide:not([aria-hidden="true"])')
    const card = slide?.querySelector('.storeCard')
    return {
      storePage: Boolean(slide?.querySelector('.storePage')),
      masonry: Boolean(slide?.querySelector('.storeGrid.storeMasonry')),
      card: Boolean(card),
      intro: Boolean(slide?.querySelector('.storeIntroText')),
      action: card?.querySelector('button.storeCardStartOverlay')?.getAttribute('aria-label') || card?.querySelector('button.downloadButton')?.getAttribute('aria-label') || '',
      library: Boolean(slide?.querySelector('.library')),
      icon: (() => { const art = slide?.querySelector('.storeCover .gameArtwork')?.getBoundingClientRect(); const cover = slide?.querySelector('.storeCover')?.getBoundingClientRect(); return art && cover ? { width: art.width, ratio: art.width / cover.width } : null })(),
    }
  })()`)
  check('catalog-tab-unified-card-layout', unified.storePage && unified.masonry && unified.card && !unified.intro && unified.action.startsWith('启动') && !unified.library, unified)
  check('store-icon-enlarged', unified.icon && unified.icon.width >= 70 && unified.icon.ratio >= 0.42, unified.icon)
  const desktopTabs = await evaluate(`(() => {
    const swiper = document.querySelector('.bplusDiscoverSwiper')
    const track = swiper?.querySelector('.bplusDiscoverSwiperTrack')
    return { isStatic: swiper?.classList.contains('isStatic') || false,
      display: track ? getComputedStyle(track).display : '',
      transform: track ? getComputedStyle(track).transform : '' }
  })()`)
  check('desktop-tabs-static-no-swiper', desktopTabs.isStatic && desktopTabs.display === 'block' && desktopTabs.transform === 'none', desktopTabs)
  await evaluate(`[...document.querySelectorAll('.bplusDiscoverStoreTabs [role="tab"]')].find((node) => node.textContent.trim() === 'GB')?.click(); true`)
  await waitFor(`document.querySelector('.bplusDiscoverSlide[aria-label="GB"] .storePage .storeCard') && document.querySelector('.bplusDiscoverSlide[aria-label="GB"]')?.getAttribute('aria-hidden') === 'false'`, 'the GB tab after a click switch', 300)
  const switchStarted = Date.now()
  const oldDuring = await evaluate(`new Promise((resolve) => {
    [...document.querySelectorAll('.bplusDiscoverStoreTabs [role="tab"]')].find((node) => node.textContent.trim() === 'HTML5')?.click()
    setTimeout(() => {
      const old = document.querySelector('.bplusDiscoverSlide[aria-label="GB"]')
      resolve({ ariaHidden: old.getAttribute('aria-hidden'), visibility: getComputedStyle(old).visibility,
        height: old.getBoundingClientRect().height, contentWidth: old.querySelector('.storePage')?.getBoundingClientRect().width || 0 })
    }, 0)
  })`)
  check('tab-switch-keeps-old-slide-visible', oldDuring.ariaHidden === 'true' && oldDuring.visibility === 'visible' && oldDuring.contentWidth > 0 && oldDuring.height === 0, oldDuring)
  await waitFor(`document.querySelector('.bplusDiscoverSlide[aria-label="HTML5"] .storeCard') && document.querySelector('.bplusDiscoverSlide[aria-label="HTML5"]')?.getAttribute('aria-hidden') === 'false' && getComputedStyle(document.querySelector('.bplusDiscoverSlide[aria-label="HTML5"]')).visibility === 'visible'`, 'the visited HTML5 tab to become active', 20)
  const switchMs = Date.now() - switchStarted
  const hiddenState = await evaluate(`(() => {
    const hidden = document.querySelector('.bplusDiscoverSlide[aria-label="GB"]')
    const style = getComputedStyle(hidden)
    const active = document.querySelector('.bplusDiscoverSlide[aria-label="HTML5"]')
    const hiddenCard = hidden.querySelector('.storePage')
    return { ariaHidden: hidden.getAttribute('aria-hidden'), visibility: style.visibility, height: style.height,
      hiddenContentWidth: hiddenCard?.getBoundingClientRect().width || 0,
      activeVisibility: getComputedStyle(active).visibility,
      activePages: document.querySelectorAll('.bplusDiscoverSlide[aria-hidden="false"] .storePage').length,
      transform: getComputedStyle(document.querySelector('.bplusDiscoverSwiperTrack')).transform }
  })()`)
  check('visited-tab-switch-fast', switchMs < 1000 && hiddenState.ariaHidden === 'true' && hiddenState.visibility === 'visible' && hiddenState.height === '0px' && hiddenState.hiddenContentWidth > 0 && hiddenState.activeVisibility === 'visible' && hiddenState.activePages === 1, { switchMs, ...hiddenState })
  await shot('unified-html5-store')

  // Crossing the phone/tablet breakpoint in place keeps the selected tab and swaps between swiper and static panels.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await waitFor(`document.querySelector('.bplusDiscoverSwiper') && !document.querySelector('.bplusDiscoverSwiper').classList.contains('isStatic') && document.querySelector('.bplusDiscoverSlide[aria-label="HTML5"]')?.getAttribute('aria-hidden') === 'false'`, 'the phone swiper to reattach on the selected tab', 100)
  await evaluate(`[...document.querySelectorAll('.bplusDiscoverStoreTabs [role="tab"]')].find((node) => node.textContent.trim() === 'GB')?.click(); true`)
  await waitFor(`document.querySelector('.bplusDiscoverSlide[aria-label="GB"]')?.getAttribute('aria-hidden') === 'false' && !document.querySelector('.bplusDiscoverSwiper').classList.contains('isStatic')`, 'the phone tab switch to GB', 100)
  await send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 900, deviceScaleFactor: 1, mobile: false })
  await waitFor(`document.querySelector('.bplusDiscoverSwiper')?.classList.contains('isStatic') && document.querySelector('.bplusDiscoverSlide[aria-label="GB"]')?.getAttribute('aria-hidden') === 'false'`, 'the static tab layout on resize', 100)
  const resizedStatic = await evaluate(`(() => {
    const swiper = document.querySelector('.bplusDiscoverSwiper')
    const track = swiper.querySelector('.bplusDiscoverSwiperTrack')
    return { isStatic: swiper.classList.contains('isStatic'), display: getComputedStyle(track).display,
      transform: getComputedStyle(track).transform,
      active: document.querySelector('.bplusDiscoverSlide[aria-hidden="false"]')?.getAttribute('aria-label') }
  })()`)
  check('responsive-tabs-use-static-panels', resizedStatic.isStatic && resizedStatic.display === 'block' && resizedStatic.transform === 'none' && resizedStatic.active === 'GB', resizedStatic)
  await evaluate(`[...document.querySelectorAll('.bplusDiscoverStoreTabs [role="tab"]')].find((node) => node.textContent.trim() === 'HTML5')?.click(); true`)
  await waitFor(`document.querySelector('.bplusDiscoverSlide[aria-label="HTML5"]')?.getAttribute('aria-hidden') === 'false'`, 'the static tab switch back to HTML5', 100)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await waitFor(`(() => { const swiper = document.querySelector('.bplusDiscoverSwiper'); const track = swiper?.querySelector('.bplusDiscoverSwiperTrack'); return swiper && !swiper.classList.contains('isStatic') && document.querySelector('.bplusDiscoverSlide[aria-label="HTML5"]')?.getAttribute('aria-hidden') === 'false' && track && getComputedStyle(track).transform !== 'none' })()`, 'the phone swiper to return on HTML5', 150)
  const resizedMobile = await evaluate(`(() => {
    const track = document.querySelector('.bplusDiscoverSwiperTrack')
    return { isStatic: document.querySelector('.bplusDiscoverSwiper').classList.contains('isStatic'), display: getComputedStyle(track).display,
      transform: getComputedStyle(track).transform,
      active: document.querySelector('.bplusDiscoverSlide[aria-hidden="false"]')?.getAttribute('aria-label') }
  })()`)
  check('responsive-tabs-return-to-swiper', resizedMobile.isStatic === false && resizedMobile.display === 'flex' && resizedMobile.transform !== 'none' && resizedMobile.active === 'HTML5', resizedMobile)
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })

  // Flash's direct-link action is an ordinary masonry card, not an extra header row.
  await navigate('#/discover?store=flash-store')
  await waitFor(`document.querySelector('.bplusDiscoverSlide[aria-label="Flash 商城"] .storeActionCard')`, 'the Flash direct-link card', 300)
  const flashCard = await evaluate(`(() => {
    const slide = document.querySelector('.bplusDiscoverSlide[aria-label="Flash 商城"]')
    const card = slide?.querySelector('.storeActionCard')
    const rect = card?.getBoundingClientRect()
    return { card: Boolean(card), title: card?.querySelector('.storeInfoTitle')?.textContent || '',
      meta: card?.querySelector('.storeInfoMeta')?.textContent || '',
      inMasonry: Boolean(card?.closest('.storeGrid.storeMasonry')),
      headDirect: Boolean(slide?.querySelector('.storeDirect')),
      intro: Boolean(slide?.querySelector('.storeIntroText')),
      size: rect ? { width: rect.width, height: rect.height } : null }
  })()`)
  check('flash-direct-link-card', flashCard.card && flashCard.title === '直链添加' && flashCard.meta.includes('.swf') && flashCard.inMasonry && !flashCard.headDirect && !flashCard.intro && flashCard.size.width > 100 && flashCard.size.height > 100, flashCard)
  await shot('flash-direct-link-card')
  await evaluate(`document.querySelector('.bplusDiscoverSlide[aria-label="Flash 商城"] .storeActionCard')?.click(); true`)
  await waitFor(`document.querySelector('.adm-popup-body')?.textContent.includes('直链添加')`, 'the direct-link sheet', 200)
  check('flash-direct-link-card-opens-sheet', true, undefined)

  // Phone / pad / PC layouts: the header entry adapts and no content or controls overflow.
  for (const [width, height, hash, label, expectText] of [
    [390, 844, '#/discover?store=gb', 'phone-store', false],
    [820, 1180, '#/discover?store=gb', 'pad-store', false],
    [1440, 900, '#/discover?store=nes', 'desktop-store', true],
    [390, 844, '#/library/nes', 'phone-library', false],
  ]) {
    const touch = label !== 'desktop-store'
    await send('Emulation.setTouchEmulationEnabled', touch ? { enabled: true, maxTouchPoints: 1 } : { enabled: false })
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: width < 768 ? 2 : 1, mobile: width < 768 })
    await navigate(hash)
    if (label.endsWith('-store')) await waitFor(`document.querySelectorAll('.bplusDiscoverSlide:not([aria-hidden="true"]) .storeCard').length > 0`, `${label} cards`, 300)
    if (label.endsWith('-library')) await waitFor(`document.querySelectorAll('.library .card').length > 0`, `${label} cards`, 300)
    await waitFor(`(() => {
      const nodes = [...document.querySelectorAll('.bplusDiscoverSlide:not([aria-hidden="true"]) .storeCard, .library .card')].filter((node) => node.getClientRects().length)
      if (!nodes.length) return false
      return nodes.every((node) => {
        const rect = node.getBoundingClientRect()
        return rect.width === 0 || (rect.left >= -1 && rect.right <= innerWidth + 1)
      })
    })()`, `${label} active content`, 200)
    await sleep(200)
    const layout = await evaluate(`(() => {
      const rectOf = (node) => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, width: r.width, height: r.height } }
      const search = document.querySelector('.bplusGlobalSearch')
      const searchRect = search ? rectOf(search) : null
      const searchText = document.querySelector('.bplusGlobalSearchText')
      const store = [...document.querySelectorAll('.bplusDiscoverSlide:not([aria-hidden="true"]) .storePage')].find((node) => node.getClientRects().length)
      const cards = store ? [...store.querySelectorAll('.storeCard')].map(rectOf).filter((rect) => rect.width > 0).slice(0, 6) : []
      const libraryCards = [...document.querySelectorAll('.library .card')].slice(0, 4).map(rectOf)
      const inside = (r) => !!r && r.left >= -1 && r.right <= innerWidth + 1
      const swiper = document.querySelector('.bplusDiscoverSwiper')
      const track = swiper?.querySelector('.bplusDiscoverSwiperTrack')
      const refresh = [...document.querySelectorAll('.storeRefresh')].find((node) => node.closest('.bplusDiscoverSlide:not([aria-hidden="true"])'))
      return {
        scrollWidth: document.documentElement.scrollWidth, width: innerWidth,
        search: search ? { rect: searchRect, ok: inside(searchRect), textVisible: getComputedStyle(searchText).display !== 'none', label: search.getAttribute('aria-label') } : null,
        cardsInside: cards.every(inside), libraryCardsInside: libraryCards.every(inside),
        tabs: swiper ? { isStatic: swiper.classList.contains('isStatic'), display: track ? getComputedStyle(track).display : '',
          transform: track ? getComputedStyle(track).transform : '' } : null,
        refreshDisplay: refresh ? getComputedStyle(refresh).display : 'absent',
      }
    })()`)
    const expectedSearch = layout.search?.ok && layout.search.label === '搜索游戏'
      && (width < 768
        ? layout.search.textVisible && layout.search.rect.width > 90 && layout.search.rect.height >= 38
        : width < 1024
          ? !layout.search.textVisible && layout.search.rect.width <= 48
          : layout.search.textVisible && layout.search.rect.width > 200)
    const expectedTabs = label === 'phone-store'
      ? layout.tabs?.isStatic === false && layout.tabs.display === 'flex'
      : label.endsWith('-store')
        ? layout.tabs?.isStatic === true && layout.tabs.display === 'block' && layout.tabs.transform === 'none'
        : layout.tabs === null
    const expectedRefresh = label === 'desktop-store' ? layout.refreshDisplay === 'flex' : label.endsWith('-store') ? layout.refreshDisplay === 'absent' : true
    check(`layout-${label}`, layout.scrollWidth <= layout.width + 1 && expectedSearch && layout.cardsInside && layout.libraryCardsInside && expectedTabs && expectedRefresh, layout)
    await shot(label)
  }

  // Classic console runtime: our keyboard scheme, on-screen gamepad and save panel drive the game; EmulatorJS's own
  // menu/virtual gamepad stay hidden and its default bindings stay off.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await navigate('#/library/nes')
  await startCard('输入与存档测试')
  await waitForRunner()
  await sleep(2500)
  const libretroUi = await evaluate(`(() => {
    const frame = document.querySelector('iframe.libretroFrame')
    const doc = frame?.contentDocument
    const style = (selector) => doc?.querySelector(selector) ? getComputedStyle(doc.querySelector(selector)).display : null
    return {
      toolbar: [...document.querySelectorAll('.runtimeToolbar button')].map((node) => node.getAttribute('aria-label')),
      menu: style('.ejs_menu_bar'), gamepad: style('.ejs_virtualGamepad_parent'), openButton: style('.ejs_virtualGamepad_open'),
      pieces: [...document.querySelectorAll('.keypadFloat')].map((node) => node.dataset.keypadPiece),
      controller: window.__XIAOCHAO_INPUT_CONTROLLER__?.family || '',
      stageReady: document.querySelector('.libretroStage')?.dataset.status === 'ready',
    }
  })()`)
  check('libretro-uses-app-toolbar-and-keypad',
    libretroUi.stageReady && libretroUi.toolbar.includes('设置') && libretroUi.toolbar.includes('隐藏屏幕键盘')
    && libretroUi.menu === 'none' && libretroUi.gamepad === 'none' && libretroUi.openButton === 'none'
    && libretroUi.pieces.length === 2 && libretroUi.controller === 'libretro', libretroUi)
  // Hide/show the on-screen gamepad from the toolbar.
  await evaluate(`document.querySelector('.runtimeToolbar [aria-label="隐藏屏幕键盘"]')?.click(); true`)
  await waitFor(`!document.querySelector('.keypadFloat')`, 'the classic console keypad to hide', 100)
  await evaluate(`document.querySelector('.runtimeToolbar [aria-label="显示屏幕键盘"]')?.click(); true`)
  await waitFor(`document.querySelectorAll('.keypadFloat').length === 2`, 'the classic console keypad to return', 100)

  const currentNesByte = () => evaluate(`(() => {
    const raw = localStorage.getItem('xiaochao.libretro.sram.input-save-demo.nes')
    return raw ? atob(raw).charCodeAt(0) : 0
  })()`)
  let nesByte = await currentNesByte()
  await evaluate(`(() => {
    const frame = document.querySelector('iframe.libretroFrame')
    frame.focus()
    frame.contentDocument?.querySelector('.ejs_parent')?.focus()
    return true
  })()`)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyZ', key: 'z', windowsVirtualKeyCode: 90, nativeVirtualKeyCode: 90 })
  await sleep(150)
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyZ', key: 'z', windowsVirtualKeyCode: 90, nativeVirtualKeyCode: 90 })
  const keySave = await waitForSave('xiaochao.libretro.sram.input-save-demo.nes', (nesByte + 1) % 256)
  check('libretro-physical-key-uses-our-scheme', Boolean(keySave), { from: nesByte, to: (nesByte + 1) % 256 })
  nesByte = (nesByte + 1) % 256

  const padKeyPoint = async (keyId) => {
    const portrait = getLayout('flash-six-portrait')
    const keys = portrait.keys.filter((key) => key.group === 'actions')
    const left = Math.min(...keys.map(({ x }) => x))
    const top = Math.min(...keys.map(({ y }) => y))
    const width = Math.max(...keys.map(({ x, width: w }) => x + w)) - left
    const height = Math.max(...keys.map(({ y, height: h }) => y + h)) - top
    const host = await evaluate(`(() => {
      const node = document.querySelector('.keypadFloat[data-keypad-piece="portrait:actions"] .keyboardCanvas')
      if (!node) return null
      const rect = node.getBoundingClientRect()
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    })()`)
    const key = keys.find((item) => item.id === keyId)
    const scale = Math.min(host.width / width, host.height / height)
    return {
      x: host.left + (host.width - width * scale) / 2 + (key.x - left + key.width / 2) * scale,
      y: host.top + (host.height - height * scale) / 2 + (key.y - top + key.height / 2) * scale,
    }
  }
  const tapPadKey = async (keyId) => {
    const point = await padKeyPoint(keyId)
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
    await sleep(100)
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await tapPadKey('flash-a')
  const padSave = await waitForSave('xiaochao.libretro.sram.input-save-demo.nes', (nesByte + 1) % 256)
  check('libretro-screen-keypad-uses-our-scheme', Boolean(padSave), { from: nesByte, to: (nesByte + 1) % 256 })
  nesByte = (nesByte + 1) % 256

  await evaluate(`document.querySelector('.runtimeToolbar [aria-label="设置"]')?.click(); true`)
  await waitFor(`document.querySelector('.runtimeSheet')?.getBoundingClientRect().height > 0`, 'the classic console settings sheet')
  await sleep(400)
  const libretroTabs = await evaluate(`[...document.querySelectorAll('.adm-tabs-tab')].map((node) => node.textContent.trim())`)
  check('libretro-settings-only-our-tabs', libretroTabs.includes('操作方案') && libretroTabs.includes('存档') && !libretroTabs.includes('画面'), libretroTabs)
  await evaluate(`[...document.querySelectorAll('.adm-tabs-tab')].find((node) => node.textContent.trim() === '存档')?.click(); true`)
  await waitFor(`document.querySelector('.emulatorSaveNew')`, 'the classic console saves tab')
  await sleep(600)
  await evaluate(`(() => {
    const input = document.querySelector('.emulatorSaveNew input')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, '验证存档')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  await evaluate(`[...document.querySelectorAll('.emulatorSaveNew button')].find((node) => node.textContent.trim() === '保存')?.click(); true`)
  await waitFor(`[...document.querySelectorAll('.emulatorSaveRow')].some((node) => node.textContent.includes('验证存档'))`, 'the classic console manual slot')
  check('libretro-manual-save-slot', await evaluate(`Object.keys(localStorage).some((key) => key.startsWith('xiaochao.libretro.slot.'))`), undefined)
  await evaluate(`[...document.querySelectorAll('.runtimeSheet button')].find((node) => node.textContent.trim() === '关闭')?.click(); true`)
  await waitFor(`!document.querySelector('.runtimeSheet')?.getBoundingClientRect().height`, 'the classic console settings sheet to close', 100)
  await sleep(300)
  await tapPadKey('flash-a')
  const advanced = await waitForSave('xiaochao.libretro.sram.input-save-demo.nes', (nesByte + 1) % 256)
  check('libretro-progress-after-save', Boolean(advanced), { from: nesByte, to: (nesByte + 1) % 256 })
  nesByte = (nesByte + 1) % 256
  await evaluate(`document.querySelector('.runtimeToolbar [aria-label="设置"]')?.click(); true`)
  await waitFor(`document.querySelector('.runtimeSheet')?.getBoundingClientRect().height > 0`, 'the settings sheet again')
  await sleep(300)
  await evaluate(`[...document.querySelectorAll('.adm-tabs-tab')].find((node) => node.textContent.trim() === '存档')?.click(); true`)
  await waitFor(`document.querySelector('.emulatorSaveRow')`, 'the saved slot list')
  await evaluate(`(() => {
    const row = [...document.querySelectorAll('.emulatorSaveRow')].find((node) => node.textContent.includes('验证存档'))
    row?.querySelector('button')?.click()
    return Boolean(row)
  })()`)
  await waitFor(`!document.querySelector('.runtimeSheet')?.getBoundingClientRect().height`, 'the sheet to close after loading', 100)
  const restored = await waitForSave('xiaochao.libretro.sram.input-save-demo.nes', (nesByte - 1) % 256, 80)
  check('libretro-load-slot-restores-progress', Boolean(restored) && await evaluate(`Boolean(document.querySelector('iframe.libretroFrame')?.contentDocument?.querySelector('#game canvas'))`), { before: nesByte, restored: (nesByte - 1) % 256 })
  await shot('libretro-phone-integrated')

  // The unified save centre lists the manual slot beside the battery/quick saves and offers restore.
  await navigate('#/saves')
  await waitFor(`document.querySelector('.saveCenter') && [...document.querySelectorAll('.saveCenterGame')].some((node) => node.textContent.includes('经典主机'))`, 'the classic console saves in the save centre', 200)
  const saveCentre = await evaluate(`(() => {
    const group = [...document.querySelectorAll('.saveCenterGame')].find((node) => node.textContent.includes('经典主机'))
    const rows = group ? [...group.querySelectorAll('.saveCenterRow')] : []
    const row = rows.find((node) => decodeURIComponent(node.querySelector('.saveCenterSlot')?.getAttribute('href') || '').includes('验证存档'))
    return {
      platform: Boolean(group), slots: rows.length,
      restore: Boolean(row && [...row.querySelectorAll('button')].some((node) => node.textContent.trim() === '恢复')),
    }
  })()`)
  check('libretro-save-centre-row-and-restore', saveCentre.platform && saveCentre.slots >= 3 && saveCentre.restore, saveCentre)

  // Desktop mouse windows narrowed below tablet/phone widths must keep a clickable refresh button.
  await send('Emulation.setTouchEmulationEnabled', { enabled: false })
  const narrowRefresh = []
  for (const [width, height] of [[900, 700], [500, 800]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    await navigate('#/discover?store=gb')
    await waitFor(`document.querySelector('.bplusDiscoverSlide:not([aria-hidden="true"]) .storeCard')`, `the narrow desktop store at ${width}px`, 300)
    narrowRefresh.push(await evaluate(`(() => {
      const button = [...document.querySelectorAll('.bplusDiscoverSlide:not([aria-hidden="true"]) .storeRefresh')][0]
      const head = button?.closest('.storeHead')
      const rect = button?.getBoundingClientRect()
      return { width: innerWidth, button: Boolean(button), display: button ? getComputedStyle(button).display : 'absent',
        headDisplay: head ? getComputedStyle(head).display : 'absent', size: rect ? { width: rect.width, height: rect.height } : null }
    })()`))
  }
  check('desktop-narrow-refresh-available', narrowRefresh.every((item) => item.button && item.display !== 'none' && item.headDisplay !== 'none' && item.size.width >= 40 && item.size.height >= 40), narrowRefresh)

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await navigate('#/home')
  await evaluate(`(() => { document.querySelector('.bplusGlobalSearch')?.click(); return true })()`)
  await waitFor(`location.hash === '#/search' && document.querySelector('.bplusSearchBar')`, 'mobile header search to open the search page')
  check('phone-header-search-opens-search', await evaluate(`Boolean(document.querySelector('.bplusSearchField input') && document.querySelector('.searchScopes'))`), undefined)
  const searchLanding = await evaluate(`(() => {
    const page = document.querySelector('.bplusSearchPage')
    const suggestions = [...document.querySelectorAll('.searchSuggest button')]
    return { welcome: Boolean(document.querySelector('.searchWelcome')), introCard: Boolean(document.querySelector('.searchIntro')),
      suggestions: suggestions.length, noOverflow: page ? page.scrollWidth <= page.clientWidth + 1 : false }
  })()`)
  check('phone-search-landing-redesigned', searchLanding.welcome && !searchLanding.introCard && searchLanding.suggestions > 0 && searchLanding.noOverflow, searchLanding)
  await shot('phone-search-page')
  const hardErrors = errors.filter((text) => !/favicon|Failed to load resource|Failed to load emulator\.min|beforeunload' confirmation panel for a frame that never had a user gesture/.test(text))
  check('no-console-errors', hardErrors.length === 0, hardErrors.slice(0, 5))
} catch (error) {
  check('verification-completed', false, error instanceof Error ? error.message : String(error))
  try {
    const debug = await evaluate(`(() => {
      const frame = document.querySelector('iframe.libretroFrame')
      return {
        stage: document.querySelector('.libretroStage')?.dataset.status,
        src: frame?.src,
        frameText: frame?.contentDocument?.body?.innerText?.slice(0, 600),
        frameError: frame?.contentDocument?.querySelector('.ejs_error_text')?.textContent || '',
        emulator: Boolean(frame?.contentWindow?.EJS_emulator),
        failed: frame?.contentWindow?.EJS_emulator?.failedToStart,
      }
    })()`)
    console.log('DEBUG', JSON.stringify(debug))
  } catch (debugError) { console.log('DEBUG-ERROR', debugError?.message) }
  console.log('PAGE-ERRORS', JSON.stringify(errors.slice(0, 20)))
  console.log('BAD-RESPONSES', JSON.stringify(badResponses.slice(0, 20)))
} finally {
  try { ws?.close() } catch {}
  chrome.kill('SIGTERM')
  await new Promise((resolve) => { chrome.once('close', resolve); setTimeout(resolve, 2000) })
  fs.rmSync(PROFILE, { recursive: true, force: true })
}
const failed = results.filter((item) => !item.ok)
console.log(`${results.length - failed.length} passed / ${failed.length} failed`)
if (!results.length || failed.length) process.exitCode = 1

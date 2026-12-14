/* Browser checks for the dropdown component contract (docs/superpowers/specs/2026-12-07-dropdown-component-consistency-design.md).
 *
 * Needs a running server with the game lists, like verify.mjs:
 *   VERIFY_BASE_URL=http://127.0.0.1:8080/ pnpm verify:dropdowns
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const CHROME = process.env.VERIFY_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const CDP_PORT = Number(process.env.VERIFY_CDP_PORT || 9347)
const BASE_URL = process.env.VERIFY_BASE_URL || 'http://127.0.0.1:8080/'
const PROFILE = `/tmp/xiaochao-dropdowns-${process.pid}`
const TOUCH = { width: 390, height: 844, deviceScaleFactor: 2 }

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

// Optional visual evidence: VERIFY_SCREENSHOTS=/tmp/dir writes one PNG per surface.
const SHOTS = process.env.VERIFY_SCREENSHOTS || ''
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

async function waitFor(expression, description, attempts = 60) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await evaluate(`!!(${expression})`)) return
    await sleep(100)
  }
  throw new Error(`timeout waiting for ${description}`)
}

// Real browser keys, routed to whichever document (the page or the same-origin runtime frame) has the focus.
const KEY_CODES = { Tab: 9, Enter: 13, Escape: 27, ArrowUp: 38, ArrowDown: 40, Home: 36, End: 35, ' ': 32 }
async function pressKey(key) {
  const code = key === ' ' ? 'Space' : key
  const windowsVirtualKeyCode = KEY_CODES[key]
  const base = { key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode }
  const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined
  await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, ...(text ? { text, unmodifiedText: text } : {}) })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
}

async function viewport(width, height, mobile = true) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile })
  await sleep(500)
}

async function load(hash) {
  await send('Emulation.setDeviceMetricsOverride', { width: TOUCH.width, height: TOUCH.height, deviceScaleFactor: 2, mobile: true })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await send('Page.navigate', { url: new URL(hash, BASE_URL).toString() })
  await waitFor(`document.getElementById('root')?.childElementCount > 0`, `app at ${hash}`)
  await sleep(600)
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

  // Java store category: a PickerSelect button, an antd-mobile Picker, no native select anywhere.
  await load('#/library/store')
  await waitFor(`document.querySelectorAll('.storeCard').length > 0`, 'the Java store list')
  const nativeSelects = await evaluate(`document.querySelectorAll('select').length`)
  const filterKind = await evaluate(`(() => {
    const el = document.querySelector('.categorySelect')
    return { tag: el?.tagName, label: el?.textContent.trim(), expanded: el?.getAttribute('aria-expanded') }
  })()`)
  check('DROP-1 store category is a component button, not a native select', nativeSelects === 0 && filterKind.tag === 'BUTTON', { nativeSelects, filterKind })
  await evaluate(`document.querySelector('.categorySelect').click(); true`)
  await waitFor(`document.querySelector('.adm-picker')`, 'the category picker')
  const picker = await evaluate(`({
    visible: !!document.querySelector('.adm-picker')?.getClientRects().length,
    options: [...document.querySelectorAll('.adm-picker-view-column-item')].map((el) => el.textContent),
  })`)
  check('DROP-2 category opens an antd-mobile Picker', picker.visible && picker.options.length > 1, picker)
  await sleep(400)
  await shot('store-category')
  const beforeFilter = await evaluate(`({
    count: document.querySelector('.storePage .count')?.textContent.trim() || '',
    first: document.querySelector('.storeCard .storeInfoTitle')?.textContent.trim() || '',
    cards: document.querySelectorAll('.storeCard').length,
  })`)
  await evaluate(`(() => {
    const item = [...document.querySelectorAll('.adm-picker-view-column-item')].find((el) => el.textContent === '角色')
    item?.click()
    return Boolean(item)
  })()`)
  // The wheel updates its value through React state; confirm in the next task, not the same one.
  await sleep(400)
  await evaluate(`[...document.querySelectorAll('.adm-picker-header-button')].at(-1)?.click(); true`)
  await sleep(700)
  const chosen = await evaluate(`({ label: document.querySelector('.categorySelect')?.textContent.trim(), selected: document.querySelector('.categorySelect')?.getAttribute('aria-expanded') })`)
  // The catalogue must actually re-filter, not just change the button label.
  await waitFor(`(() => {
    const first = document.querySelector('.storeCard .storeInfoTitle')?.textContent.trim() || ''
    const count = document.querySelector('.storePage .count')?.textContent.trim() || ''
    const settled = count && count !== '加载中' && count !== '加载失败'
    return settled && first !== '' && (first !== ${JSON.stringify(beforeFilter.first)} || count !== ${JSON.stringify(beforeFilter.count)})
  })()`, 'the re-filtered catalog', 80)
  const afterFilter = await evaluate(`({
    count: document.querySelector('.storePage .count')?.textContent.trim() || '',
    first: document.querySelector('.storeCard .storeInfoTitle')?.textContent.trim() || '',
    cards: document.querySelectorAll('.storeCard').length,
  })`)
  check('DROP-3 choosing a category updates the filter button and the list',
    chosen.label === '角色' && afterFilter.cards > 0 && (afterFilter.first !== beforeFilter.first || afterFilter.count !== beforeFilter.count), { chosen, before: beforeFilter, after: afterFilter })

  // Put the store back to 全部分类 so later checks see the full catalogue.
  await evaluate(`document.querySelector('.categorySelect').click(); true`)
  await waitFor(`document.querySelector('.adm-picker')`, 'the category picker to restore', 50)
  await sleep(300)
  await evaluate(`(() => {
    const item = [...document.querySelectorAll('.adm-picker-view-column-item')].find((el) => el.textContent === '全部分类')
    item?.click()
    return Boolean(item)
  })()`)
  await sleep(400)
  await evaluate(`[...document.querySelectorAll('.adm-picker-header-button')].at(-1)?.click(); true`)
  await sleep(700)
  const restored = await evaluate(`document.querySelector('.categorySelect')?.textContent.trim()`)
  check('DROP-3B the full catalogue is restored', restored === '全部分类', { restored })

  // Theme menu: an antd-mobile action sheet with every theme, driven by real keys.
  const triggerFocused = await evaluate(`(() => {
    const trigger = document.querySelector('.headerActions [aria-label="主题与材质"]')
    trigger?.focus()
    return document.activeElement === trigger
  })()`)
  check('DROP-4 the theme trigger can take keyboard focus', triggerFocused === true)
  await pressKey('Enter')
  await waitFor(`document.querySelector('.adm-popup.themeActionSheet .adm-action-sheet[role="dialog"]')`, 'the keyboard-ready theme action sheet')
  const themeSheet = await evaluate(`({
    visible: !!document.querySelector('.adm-popup.themeActionSheet')?.getClientRects().length,
    options: [...document.querySelectorAll('.themeActionOption')].map((el) => el.textContent.trim()),
  })`)
  check('DROP-4 theme menu is an antd-mobile ActionSheet with all themes', themeSheet.visible && themeSheet.options.length === 5, themeSheet)
  const themeKeys = await evaluate(`(() => {
    const sheet = document.querySelector('.adm-popup.themeActionSheet .adm-action-sheet')
    const items = [...sheet.querySelectorAll('.adm-action-sheet-button-item')]
    const checked = items.filter((el) => el.getAttribute('aria-checked') === 'true')
    return {
      role: sheet.getAttribute('role'),
      label: sheet.getAttribute('aria-label'),
      focusInSheet: sheet.contains(document.activeElement),
      focusedText: document.activeElement?.textContent?.trim(),
      checkedCount: checked.length,
      checkedText: checked[0]?.textContent?.trim(),
      actionRoles: items.slice(0, 4).map((el) => el.getAttribute('role')),
      glassRole: items[4]?.getAttribute('role'),
      cancelRole: items.at(-1)?.getAttribute('role'),
      tabIndexes: items.map((el) => el.tabIndex),
    }
  })()`)
  check('DROP-4K theme sheet is an accessible keyboard menu focused on the current theme',
    themeKeys.role === 'dialog' && themeKeys.label === '主题与材质' && themeKeys.focusInSheet && themeKeys.checkedCount === 2 &&
    themeKeys.focusedText === themeKeys.checkedText && themeKeys.actionRoles.slice(0, 4).every((role) => role === 'menuitemradio') && themeKeys.glassRole === 'menuitemcheckbox' &&
    themeKeys.cancelRole === 'menuitem' && themeKeys.tabIndexes.every((index) => index === 0), themeKeys)
  await shot('theme-sheet')
  await pressKey('ArrowDown')
  const themeFocusedAfterArrow = await evaluate(`document.activeElement?.textContent?.trim()`)
  await pressKey('Enter')
  // destroyOnClose removes the popup after its exit animation; wait for that, not just for the state flag.
  await waitFor(`!document.querySelector('.adm-popup.themeActionSheet')`, 'the theme sheet to close', 50)
  const theme = await evaluate(`({ applied: document.documentElement.dataset.appTheme, stored: localStorage.getItem('xiaochao.theme.v1'), focus: document.activeElement?.getAttribute('aria-label') })`)
  check('DROP-5 keyboard choosing a theme applies it, closes the sheet and returns focus',
    theme.stored === 'dark' && theme.applied === 'dark' && theme.focus === '主题与材质', { focusedAfterArrow: themeFocusedAfterArrow, theme })

  // At a desktop width the visible sheet body is the 420px centred one the design asks for (not the 0×0 wrapper).
  await viewport(1365, 768, false)
  await evaluate(`document.querySelector('.headerActions [aria-label="主题与材质"]').click(); true`)
  await waitFor(`document.querySelector('.adm-popup.themeActionSheet .adm-popup-body')`, 'the theme sheet at desktop width', 60)
  await sleep(500)
  const wideSheet = await evaluate(`(() => {
    const body = document.querySelector('.adm-popup.themeActionSheet .adm-popup-body')
    const rect = body.getBoundingClientRect()
    return {
      width: rect.width, left: rect.left, center: rect.left + rect.width / 2, viewport: window.innerWidth,
      radius: parseFloat(getComputedStyle(body).borderTopLeftRadius),
    }
  })()`)
  check('DROP-5W the theme sheet is at most 420px and centred on a wide screen',
    wideSheet.width <= 421 && Math.abs(wideSheet.center - wideSheet.viewport / 2) <= 2 && wideSheet.radius >= 20, wideSheet)
  // Tab leaves the sheet, as the old menu did, and gives the focus back to the trigger.
  await pressKey('Tab')
  await waitFor(`!document.querySelector('.adm-popup.themeActionSheet')`, 'the theme sheet to close on Tab', 50)
  const tabClosed = await evaluate(`document.activeElement?.getAttribute('aria-label')`)
  check('DROP-5T Tab closes the theme sheet and returns focus to the trigger', tabClosed === '主题与材质', { focus: tabClosed })
  await viewport(TOUCH.width, TOUCH.height, true)
  await sleep(500)

  // The runtime surfaces need a game. Set VERIFY_J2ME_FILE (e.g. 都市摩天楼.jar) to exercise them.
  const J2ME_FILE = process.env.VERIFY_J2ME_FILE || ''
  if (J2ME_FILE) {
    // The game runs in a same-origin iframe; its toolbar, settings sheet and keypad live in that document.
    const FRAME = `document.querySelector('iframe.runtimeFrame')?.contentDocument`
    const WINDOW = `document.querySelector('iframe.runtimeFrame')?.contentWindow`
    await load(`#/play/j2me/${encodeURIComponent(J2ME_FILE)}?tab=j2me&name=Verify%20J2ME`)
    await waitFor(`${FRAME}?.querySelector('.runtimeToolbar [aria-label="设置"]')`, 'the runtime toolbar', 200)
    await evaluate(`${FRAME}.querySelector('.runtimeToolbar [aria-label="设置"]').click(); true`)
    await waitFor(`${FRAME}?.querySelector('.touchLayoutEditor')`, 'the touch layout editor', 100)
    const editor = await evaluate(`(() => {
      const doc = ${FRAME}
      return {
        selects: doc.querySelectorAll('.touchLayoutEditor select').length,
        pickers: doc.querySelectorAll('.touchLayoutEditor .pickerSelect').length,
        fields: doc.querySelectorAll('.touchLayoutEditor .touchLayoutField, .touchLayoutSlot, .touchLayoutAction').length,
      }
    })()`)
    check('DROP-6 touch layout editor uses component pickers, not native selects', editor.selects === 0 && editor.pickers >= 20, editor)
    await evaluate(`(() => {
      const doc = ${FRAME}
      const content = doc.querySelector('.runtimeSettingsTabs > .adm-tabs-content')
      const editor = doc.querySelector('.touchLayoutEditor')
      if (content && editor) content.scrollTop = editor.offsetTop - 40
      return true
    })()`)
    await sleep(300)
    await shot('touch-layout')
    await evaluate(`(() => {
      const doc = ${FRAME}
      const field = [...doc.querySelectorAll('.touchLayoutField')].find((el) => el.textContent.includes('方向键'))
      field?.querySelector('.pickerSelect')?.click()
      return true
    })()`)
    await waitFor(`${FRAME}?.querySelector('.adm-picker')`, 'the D-pad picker', 50)
    await evaluate(`(() => {
      const doc = ${FRAME}
      const item = [...doc.querySelectorAll('.adm-picker-view-column-item')].find((el) => el.textContent === '左右镜像')
      item?.click()
      return true
    })()`)
    await sleep(400)
    await evaluate(`${FRAME}.querySelectorAll('.adm-picker-header-button').item(${FRAME}.querySelectorAll('.adm-picker-header-button').length - 1)?.click(); true`)
    await sleep(500)
    const dpad = await evaluate(`${WINDOW}?.__XIAOCHAO_TOUCH_LAYOUT_ADAPTER__?.get?.().dpad`)
    check('DROP-7 choosing a touch-layout value saves it', dpad === 'mirror', { dpad })

    // Floating keypad menu: an ActionSheet with the size/opacity steppers and the five commands.
    await evaluate(`(() => {
      const doc = ${FRAME}
      ;[...doc.querySelectorAll('.adm-selector-item')].find((el) => el.textContent.includes('浮空'))?.click()
      return true
    })()`)
    await sleep(400)
    await evaluate(`(() => {
      const doc = ${FRAME}
      ;[...doc.querySelectorAll('.runtimeSheetHeader button')].find((el) => el.textContent.includes('关闭'))?.click()
      return true
    })()`)
    await sleep(600)
    await waitFor(`${FRAME}?.querySelector('.keypadPieceHandle')`, 'the floating keypad handle', 60)
    await evaluate(`${FRAME}.querySelector('.keypadPieceHandle').click(); true`)
    await waitFor(`${FRAME}?.querySelector('.adm-popup.keypadActionSheet .adm-action-sheet[role="dialog"]')`, 'the keyboard-ready floating keypad menu', 60)
    const menu = await evaluate(`(() => {
      const doc = ${FRAME}
      const sheet = doc.querySelector('.adm-popup.keypadActionSheet .adm-action-sheet')
      const items = [...sheet.querySelectorAll('.adm-action-sheet-button-item')]
      const commands = [...sheet.querySelectorAll('.adm-action-sheet-button-list .adm-action-sheet-button-item')]
      return {
        visible: !!doc.querySelector('.keypadActionSheet')?.getClientRects().length,
        role: sheet.getAttribute('role'),
        label: sheet.getAttribute('aria-label'),
        focusInSheet: sheet.contains(doc.activeElement),
        focusedText: doc.activeElement?.textContent?.trim(),
        actions: items.map((el) => el.textContent.trim()),
        commandRoles: commands.map((el) => el.getAttribute('role')),
        cancelRole: sheet.querySelector('.adm-action-sheet-cancel .adm-action-sheet-button-item')?.getAttribute('role'),
        tabIndexes: items.map((el) => el.tabIndex),
        steppers: [...doc.querySelectorAll('.keypadActionSheet .keypadMenuRow')].map((el) => el.textContent.trim()),
      }
    })()`)
    check('DROP-8 floating keypad menu is an ActionSheet with steppers and commands',
      menu.visible && menu.steppers.length === 2 && ['恢复默认位置和大小', '固定到布局中（取消浮空）', '隐藏键盘', '操作方案设置…'].every((text) => menu.actions.includes(text)), menu)
    check('DROP-8K keypad menu is an accessible, keyboard-focusable command list',
      menu.role === 'dialog' && menu.label === '键盘菜单' && menu.focusInSheet && menu.focusedText === '恢复默认位置和大小' &&
      menu.commandRoles.every((role) => role === 'menuitem') && menu.cancelRole === 'menuitem' &&
      menu.tabIndexes.every((index) => index === 0), menu)
    await shot('keypad-menu')

    // Escape (a real key) reaches useNativeBack now that the game input mapping excludes the sheet.
    await pressKey('Escape')
    await waitFor(`!${FRAME}?.querySelector('.keypadActionSheet')`, 'the keypad menu to close with Escape', 60)
    const escaped = await evaluate(`({ open: !!${FRAME}?.querySelector('.keypadActionSheet'), visible: ${FRAME}?.body.dataset.keypadVisible })`)
    check('DROP-8E Escape closes the floating keypad menu without hiding the keypad',
      escaped.open === false && escaped.visible !== 'false', escaped)

    // Reopen and use ArrowDown/ArrowDown/Enter to activate 隐藏键盘.
    await evaluate(`${FRAME}.querySelector('.keypadPieceHandle').click(); true`)
    await waitFor(`${FRAME}?.querySelector('.adm-popup.keypadActionSheet .adm-action-sheet[role="dialog"]')`, 'the keypad menu to reopen', 60)
    await sleep(200)
    await pressKey('ArrowDown')
    await pressKey('ArrowDown')
    const keypadFocused = await evaluate(`${FRAME}?.activeElement?.textContent?.trim()`)
    check('DROP-9K arrow keys move the keypad menu focus to 隐藏键盘', keypadFocused === '隐藏键盘', { focus: keypadFocused })

    // A short landscape viewport caps the sheet body and scrolls its content instead of clipping the top.
    await pressKey('Escape')
    await waitFor(`!${FRAME}?.querySelector('.keypadActionSheet')`, 'the keypad menu to close before landscape', 60)
    await viewport(844, 390, true)
    await sleep(800)
    await waitFor(`${FRAME}?.querySelector('.keypadPieceHandle')`, 'the floating keypad handle in landscape', 60)
    await evaluate(`${FRAME}.querySelector('.keypadPieceHandle').click(); true`)
    await waitFor(`${FRAME}?.querySelector('.adm-popup.keypadActionSheet .adm-action-sheet[role="dialog"]')`, 'the keypad menu in landscape', 60)
    await sleep(200)
    const landscape = await evaluate(`(() => {
      const doc = ${FRAME}
      const body = doc.querySelector('.adm-popup.keypadActionSheet .adm-popup-body')
      const sheet = body?.querySelector('.adm-action-sheet')
      const rect = body.getBoundingClientRect()
      const inside = (node) => {
        const box = node.getBoundingClientRect()
        return box.top >= rect.top - 1 && box.bottom <= rect.bottom + 1
      }
      const steppers = [...doc.querySelectorAll('.keypadActionSheet .keypadMenuRow button')]
      const commands = [...doc.querySelectorAll('.keypadActionSheet .adm-action-sheet-button-list .adm-action-sheet-button-item')]
      sheet.scrollTop = 0
      const firstStepper = inside(steppers[0])
      sheet.scrollTop = sheet.scrollHeight
      const lastCommand = inside(commands.at(-1))
      sheet.scrollTop = 0
      return {
        top: rect.top, bottom: rect.bottom, height: rect.height, viewport: doc.defaultView.innerHeight,
        overflowY: getComputedStyle(sheet).overflowY,
        scrollable: sheet.scrollHeight > sheet.clientHeight + 1,
        firstStepper, lastCommand,
        scrollHeight: sheet.scrollHeight, clientHeight: sheet.clientHeight,
      }
    })()`)
    check('DROP-9L landscape keypad sheet stays in the viewport and scrolls to every control',
      landscape.top >= -1 && landscape.bottom <= landscape.viewport + 1 && landscape.overflowY === 'auto' &&
      landscape.scrollable && landscape.firstStepper && landscape.lastCommand, landscape)
    await pressKey('Escape')
    await waitFor(`!${FRAME}?.querySelector('.keypadActionSheet')`, 'the landscape keypad menu to close', 60)
    await viewport(TOUCH.width, TOUCH.height, true)
    await sleep(800)

    // Back in portrait: reopen and activate 隐藏键盘 with Enter.
    await waitFor(`${FRAME}?.querySelector('.keypadPieceHandle')`, 'the floating keypad handle after landscape', 60)
    await evaluate(`${FRAME}.querySelector('.keypadPieceHandle').click(); true`)
    await waitFor(`${FRAME}?.querySelector('.adm-popup.keypadActionSheet .adm-action-sheet[role="dialog"]')`, 'the keypad menu to hide with the keyboard', 60)
    await sleep(200)
    await pressKey('ArrowDown')
    await pressKey('ArrowDown')
    await pressKey('Enter')
    await sleep(700)
    const hidden = await evaluate(`${FRAME}?.body.dataset.keypadVisible`)
    check('DROP-9 floating keypad commands still work', hidden === 'false', { hidden })

    // The simulator's own panel (panel.js) also drops its native selects for the same picker.
    await evaluate(`${FRAME}.querySelector('.runtimeToolbar [aria-label="设置"]').click(); true`)
    await evaluate(`(() => {
      const doc = ${FRAME}
      ;[...doc.querySelectorAll('.adm-tabs-tab')].find((el) => el.textContent.includes('模拟器'))?.click()
      return true
    })()`)
    await waitFor(`${FRAME}?.querySelector('.gameSettingsHost .opt-select')`, 'the emulator settings', 80)
    const emulator = await evaluate(`(() => {
      const doc = ${FRAME}
      return {
        selects: doc.querySelectorAll('.gameSettingsHost select').length,
        buttons: [...doc.querySelectorAll('.gameSettingsHost .opt-select')].map((el) => el.textContent.trim()).slice(0, 4),
      }
    })()`)
    check('DROP-10 simulator settings use component buttons, not native selects', emulator.selects === 0 && emulator.buttons.length > 0, emulator)
    const firstOption = await evaluate(`(() => {
      const doc = ${FRAME}
      const button = doc.querySelector('.gameSettingsHost .opt-select')
      button?.click()
      return button?.textContent.trim()
    })()`)
    await waitFor(`${FRAME}?.querySelector('.adm-picker')`, 'the simulator setting picker', 50)
    await sleep(300)
    await shot('emulator-setting')
    const chosen = await evaluate(`(() => {
      const doc = ${FRAME}
      const items = [...doc.querySelectorAll('.adm-picker-view-column-item')]
      const target = items.find((el) => el.textContent !== ${JSON.stringify(firstOption)})
      target?.click()
      return target?.textContent || null
    })()`)
    await sleep(400)
    await evaluate(`${FRAME}.querySelectorAll('.adm-picker-header-button').item(${FRAME}.querySelectorAll('.adm-picker-header-button').length - 1)?.click(); true`)
    await sleep(500)
    const applied = await evaluate(`${FRAME}?.querySelector('.gameSettingsHost .opt-select')?.textContent.trim()`)
    check('DROP-11 choosing a simulator setting applies it', Boolean(chosen) && applied === chosen, { firstOption, chosen, applied })

    // A malformed URL lock is not one of the option values (selectedIndex -1); the panel must still render its
    // component buttons instead of throwing and unmounting the settings sheet.
    await load(`/?theme=xyz#/play/j2me/${encodeURIComponent(J2ME_FILE)}?tab=j2me&name=Malformed%20Lock`)
    await waitFor(`${FRAME}?.querySelector('.runtimeToolbar [aria-label="设置"]')`, 'the runtime toolbar with a malformed lock', 200)
    await evaluate(`${FRAME}.querySelector('.runtimeToolbar [aria-label="设置"]').click(); true`)
    await sleep(500)
    await evaluate(`(() => {
      const doc = ${FRAME}
      ;[...doc.querySelectorAll('.adm-tabs-tab')].find((el) => el.textContent.includes('模拟器'))?.click()
      return true
    })()`)
    await waitFor(`${FRAME}?.querySelector('.gameSettingsHost .opt-select')`, 'the emulator settings with a malformed lock', 100)
    const malformed = await evaluate(`(() => {
      const doc = ${FRAME}
      return {
        selects: doc.querySelectorAll('.gameSettingsHost select').length,
        buttons: doc.querySelectorAll('.gameSettingsHost .opt-select').length,
        sheet: !!doc.querySelector('.runtimeSheet'),
        labels: [...doc.querySelectorAll('.gameSettingsHost .opt-select')].map((el) => el.textContent.trim()).slice(0, 3),
      }
    })()`)
    check('DROP-12 a malformed URL lock still renders the simulator panel',
      malformed.selects === 0 && malformed.buttons > 0 && malformed.sheet, malformed)
  }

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

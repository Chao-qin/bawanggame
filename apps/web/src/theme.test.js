import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { applyTheme, installTheme, readGlass, readTheme, GLASS_KEY, THEME_KEY, THEMES, writeGlass, writeTheme } from './theme.js'

const css = readFileSync(new URL('./mobile-ui.css', import.meta.url), 'utf8')
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const PALETTES = ['dark', 'light', 'retro', 'amoled', 'contrast']

function palette(id) {
  const block = css.match(new RegExp(`\\[data-app-theme="${id}"\\] \\{([^}]*)\\}`))[1]
  return Object.fromEntries([...block.matchAll(/--ui-([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]))
}

function fakeWindow({ stored = {}, light = false, transparency = false, throws = false, parent } = {}) {
  const target = new EventTarget()
  const media = Object.assign(new EventTarget(), { matches: light })
  const lowTransparency = Object.assign(new EventTarget(), { matches: transparency })
  const meta = { content: '', setAttribute(_, value) { this.content = value } }
  const root = { dataset: {} }
  const win = {
    meta, media, stored, CustomEvent: Event,
    document: { documentElement: root, querySelector: () => meta },
    getComputedStyle: () => ({ getPropertyValue: () => ` ${palette(root.dataset.appTheme).background}` }),
    matchMedia: (query = '') => (query.includes('reduced-transparency') ? lowTransparency : media),
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
    get localStorage() {
      if (throws) throw new Error('denied')
      return { getItem: (key) => stored[key] ?? null, setItem: (key, value) => { stored[key] = value } }
    },
  }
  win.parent = parent || win
  win.transparency = lowTransparency
  return win
}
const shown = (win) => win.document.documentElement.dataset.appTheme
const storageEvent = (key) => Object.assign(new Event('storage'), { key })

test('an unknown or missing choice follows the system, also when it changes', () => {
  const win = fakeWindow({ stored: { [THEME_KEY]: 'constructor' }, light: true })
  const uninstall = installTheme(win)
  assert.equal(readTheme(win), 'system')
  assert.equal(shown(win), 'light')
  win.media.matches = false
  win.media.dispatchEvent(new Event('change'))
  assert.equal(shown(win), 'dark')
  uninstall()
  win.media.matches = true
  win.media.dispatchEvent(new Event('change'))
  assert.equal(shown(win), 'dark')
})

test('a saved choice wins over the system and reaches other documents through the storage event', () => {
  const stored = {}
  const app = fakeWindow({ stored, light: true })
  const tab = fakeWindow({ stored, light: true })
  installTheme(app)
  installTheme(tab)
  writeTheme('retro', app)
  assert.equal(shown(app), 'retro')
  assert.equal(app.meta.content, palette('retro').background)
  tab.dispatchEvent(storageEvent('unrelated'))
  assert.equal(shown(tab), 'light')
  tab.dispatchEvent(storageEvent(THEME_KEY))
  assert.equal(shown(tab), 'retro')
})

test('without storage the choice still applies, and the runtime frame takes it from its parent', () => {
  const app = fakeWindow({ throws: true })
  installTheme(app)
  assert.equal(shown(app), 'dark')
  writeTheme('light', app)
  assert.equal(shown(app), 'light')
  const frame = fakeWindow({ throws: true, parent: app })
  installTheme(frame)
  assert.equal(shown(frame), 'light')
})

test('the system reduce-transparency preference keeps glass off', () => {
  const win = fakeWindow({ light: true, transparency: true })
  installTheme(win)
  writeGlass(true, win)
  assert.equal(readGlass(win), true)
  assert.equal(win.document.documentElement.dataset.glass, 'off')
  win.transparency.matches = false
  win.transparency.dispatchEvent(new Event('change'))
  assert.equal(win.document.documentElement.dataset.glass, 'on')
})

test('glass is on by default and can be turned off without changing the theme', () => {
  const win = fakeWindow({ light: true })
  installTheme(win)
  assert.equal(readGlass(win), true)
  assert.equal(win.document.documentElement.dataset.glass, 'on')
  writeGlass(false, win)
  assert.equal(readGlass(win), false)
  assert.equal(win.document.documentElement.dataset.glass, 'off')
  assert.equal(win.stored[GLASS_KEY], 'off')
  assert.equal(shown(win), 'light')
  writeGlass(true, win)
  assert.equal(win.document.documentElement.dataset.glass, 'on')
  assert.equal(win.stored[GLASS_KEY], 'on')
  assert.equal(shown(win), 'light')
})

test('a stored glass choice beats a parent-provided flag', () => {
  const parent = fakeWindow()
  parent.__XIAOCHAO_GLASS__ = 'on'
  const win = fakeWindow({ parent })
  installTheme(win)
  assert.equal(readGlass(win), true)
  writeGlass(false, win)
  assert.equal(readGlass(win), false)
  assert.equal(win.document.documentElement.dataset.glass, 'off')
})

test('glass changes reach another document through the storage event', () => {
  const stored = {}
  const app = fakeWindow({ stored })
  const tab = fakeWindow({ stored })
  installTheme(app)
  installTheme(tab)
  writeGlass(false, app)
  tab.dispatchEvent(storageEvent(GLASS_KEY))
  assert.equal(tab.document.documentElement.dataset.glass, 'off')
  writeGlass(true, app)
  tab.dispatchEvent(storageEvent(GLASS_KEY))
  assert.equal(tab.document.documentElement.dataset.glass, 'on')
})

test('the boot script in index.html picks the same glass choice as the module', () => {
  const boot = html.match(/<script>([\s\S]*?)<\/script>/)[1]
  for (const stored of [{}, { [GLASS_KEY]: 'off' }, { [GLASS_KEY]: 'on' }]) {
    for (const light of [false, true]) {
      const expected = fakeWindow({ light, stored })
      const actual = fakeWindow({ light, stored: { ...stored } })
      applyTheme(expected)
      new Function('window', 'document', boot)(actual, actual.document)
      assert.equal(actual.document.documentElement.dataset.glass, expected.document.documentElement.dataset.glass)
    }
  }
})

test('glass tints app chrome without filtering the header box that hosts fixed sheets', () => {
  assert.match(css, /\[data-glass\] \.header::before,\s*\n\s*\[data-glass\] \.headerBar::before \{/)
  assert.match(css, /\[data-glass\] \.headerBar::before \{ content: none; \}/)
  assert.match(css, /\[data-glass="on"\] \.header::before,\s*\n\s*\[data-glass="on"\] \.adm-popup :is\(\.optionSheet, \.runtimeSheet\)/)
  assert.doesNotMatch(css, /\[data-glass="on"\] \.header\s*\{[^}]*backdrop-filter/)
  assert.doesNotMatch(css, /\[data-glass="on"\] \.runtimeSheetPanel\s*\{[^}]*backdrop-filter/)
  assert.match(css, /\[data-glass\] \.adm-popup :is\(\.optionSheet, \.runtimeSheet\)/)
  assert.match(css, /@supports \(\(backdrop-filter: blur\(1px\)\)/)
  assert.match(css, /\[data-glass\] \.downloadBall::after/)
  assert.doesNotMatch(css, /\[data-glass="on"\] \.downloadBall\s*\{[^}]*backdrop-filter/)
  assert.doesNotMatch(css, /\[data-glass="on"\][^{]*\.playerStage/)
  assert.doesNotMatch(css, /\[data-glass="on"\][^{]*\.playerCanvas/)
  assert.match(css, /--ui-glass-tint: rgb\(255 252 245 \/ 0\.72\)/)
  assert.match(css, /--ui-glass-scrim:/)
  assert.match(css, /box-shadow: var\(--ui-glass-shadow\)/)
  assert.match(css, /background: var\(--ui-glass-scrim\)/)
  assert.match(css, /body\[data-popup-open="true"\] \.tabs/)
  assert.match(css, /prefers-reduced-transparency: reduce/)
})

test('the phone media query swaps the glass pseudo from .header to .headerBar', () => {
  const phone = css.slice(css.indexOf('@media (max-width: 767px), (pointer: coarse) and (max-height: 599px)', css.indexOf('V2 glass material')))
  assert.match(phone, /\[data-glass\] \.header::before \{ content: none; \}/)
  assert.match(phone, /\[data-glass\] \.headerBar::before \{ content: ""; \}/)
  assert.match(phone, /\[data-glass="on"\] \.headerBar::before,\s*\n\s*\[data-glass="on"\] \.tabs/)
})

test('the boot script in index.html picks the same theme and browser colour as the module', () => {
  const boot = html.match(/<script>([\s\S]*?)<\/script>/)[1]
  for (const choice of [...THEMES.map(({ id }) => id), 'constructor', undefined]) {
    for (const light of [false, true]) {
      for (const options of [{ stored: choice ? { [THEME_KEY]: choice } : {} }, { throws: true, parent: { __XIAOCHAO_THEME__: choice } }]) {
        const expected = fakeWindow({ light, ...options })
        const actual = fakeWindow({ light, ...options })
        applyTheme(expected)
        new Function('window', 'document', boot)(actual, actual.document)
        assert.equal(shown(actual), shown(expected))
        assert.equal(actual.document.documentElement.dataset.glass, expected.document.documentElement.dataset.glass)
        assert.equal(actual.meta.content, expected.meta.content)
      }
    }
  }
})

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

test('every palette defines the same tokens', () => {
  const names = Object.keys(palette('dark')).sort()
  for (const id of PALETTES) assert.deepEqual(Object.keys(palette(id)).sort(), names)
})

test('text meets AA contrast in every palette', () => {
  const grounds = ['background', 'surface', 'raised', 'accent-soft']
  const pairs = [
    ...['text', 'muted', 'accent', 'danger', 'success'].flatMap((ink) => grounds.map((ground) => [ink, ground])),
    ['accent-ink', 'accent'], ['accent-ink', 'danger'], ['accent-ink', 'warning'], ['accent-ink', 'success'],
    ['stage-text', 'stage'],
  ]
  for (const id of PALETTES) {
    const colors = palette(id)
    for (const [ink, ground] of pairs) {
      const ratio = contrast(colors[ink], colors[ground])
      assert.ok(ratio >= 4.5, `${id}: ${ink} on ${ground} is ${ratio.toFixed(2)}`)
    }
  }
})

import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

// Dropdowns are antd-mobile Pickers/ActionSheets (components/PickerSelect.jsx, ThemeMenu.jsx, runtime/KeypadPiece.jsx);
// a native <select> would render the operating system's own popup and ignore the app theme.
const SRC = new URL('./', import.meta.url)
const TOUCH_LAYOUT = new URL('../../../runtime/j2me/touch-layout.js', import.meta.url)

function files(directory = SRC) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory)
    return entry.isDirectory() ? files(url) : [url]
  })
}

const isSource = (url) => /\.(?:js|jsx)$/.test(url.pathname) && !url.pathname.endsWith('.test.js')

test('dropdowns use the component library, not native selects', () => {
  for (const url of files().filter(isSource)) {
    const source = readFileSync(url, 'utf8')
    assert.doesNotMatch(source, /<select\b/, `${url.pathname}: use components/PickerSelect.jsx instead of a native select`)
    assert.doesNotMatch(source, /createElement\(\s*['"]select['"]/, `${url.pathname}: use components/PickerSelect.jsx instead of a native select`)
  }
  // The runtime touch layout editor is React now; the vanilla module must not build its own select controls.
  assert.doesNotMatch(readFileSync(TOUCH_LAYOUT, 'utf8'), /renderControls/, 'runtime/j2me/touch-layout.js must not render native select controls')
})

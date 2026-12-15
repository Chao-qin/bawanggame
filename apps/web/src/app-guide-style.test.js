import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

function block(css, selector) {
  const index = css.indexOf(selector)
  assert.notEqual(index, -1, `missing ${selector}`)
  const start = css.indexOf('{', index)
  const end = css.indexOf('}', start)
  return css.slice(start + 1, end)
}

const declaration = (declarations, property) => (declarations.match(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`)) || [])[1]?.trim()

test('the guide buttons fill with the accent outside the app shell', () => {
  // The guide is rendered beside .appShell (App.jsx), so the app-shell primary override never reaches it and the library's
  // light default leaves white text on a near-white button. The guide must name its own fill.
  const primary = block(read('./mobile-ui.css'), '.appGuide .adm-button-primary:not(.adm-button-fill-outline, .adm-button-fill-none)')
  assert.equal(declaration(primary, 'background-color'), 'var(--ui-accent)')
  assert.equal(declaration(primary, 'color'), 'var(--ui-accent-ink)')
  assert.equal(declaration(primary, 'border-color'), 'var(--ui-accent)')
})

test('the lobby card stacks its copy above a full-width download button', () => {
  const source = read('./components/AppDownloadGuide.jsx')
  assert.match(source, /<div className="appGuideHead">/)
  assert.match(source, /<Button block color="primary" className="appGuideDownload"/)
  const card = block(read('./mobile-ui.css'), '.appGuideCard')
  assert.match(card, /display:\s*grid/)
  assert.equal(declaration(block(read('./mobile-ui.css'), '.appGuideHead'), 'display'), 'flex')
  // The base .appGuide only positions the guide now; the pill still needs its own one-line flex row.
  assert.equal(declaration(block(read('./mobile-ui.css'), '.appGuidePill'), 'display'), 'flex')
})

test('the app invitation and download ball stay off the boot and failure screens', () => {
  const css = read('./mobile-ui.css')
  assert.match(css, /body\.runtimeStarting \.appGuide,\s*body\.runtimeFailed \.appGuide,\s*body\.runtimeFrameStarting \.appGuide,\s*body\.runtimeFrameFailed \.appGuide \{ display: none; \}/)
  assert.match(css, /body\.runtimeStarting \.downloadBallDock,\s*body\.runtimeFailed \.downloadBallDock,\s*body\.runtimeFrameStarting \.downloadBallDock,\s*body\.runtimeFrameFailed \.downloadBallDock \{ display: none; \}/)
})

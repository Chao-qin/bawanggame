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

const pixels = (declarations, property) => {
  const match = declarations.match(new RegExp(`${property}\\s*:\\s*(\\d+)px`))
  return match ? Number(match[1]) : null
}

const declaration = (declarations, property) => (declarations.match(new RegExp(`${property}\\s*:\\s*([^;]+)`)) || [])[1]?.trim()

test('the list skeleton reserves exactly the real card height', () => {
  const skeleton = block(read('./components/list-view.css'), '.skeletonCard')
  const card = block(read('./mobile-ui.css'), '.card, .miniCard')
  assert.equal(pixels(skeleton, 'min-height'), pixels(card, 'min-height'))
  assert.ok(pixels(skeleton, 'min-height') > 0)
  // The same box around the same 64px artwork: swapping the skeleton for cards must not move the rows.
  assert.equal(declaration(skeleton, 'padding'), declaration(card, 'padding'))
  assert.equal(declaration(skeleton, 'gap'), declaration(card, 'gap'))
})

test('the store skeleton matches a store card body plus its border', () => {
  const skeleton = block(read('./components/list-view.css'), '.storeGrid .skeletonCard')
  const body = block(read('./mobile-ui.css'), '.storeCard .storeCardBody')
  assert.equal(pixels(skeleton, 'min-height'), pixels(body, 'min-height') + 2)
})

test('the skeleton artwork keeps the responsive .gameArtwork sizing', () => {
  // Without the shared class the artwork collapses to a fixed size and the boxes diverge at wide viewports.
  assert.match(read('./components/ListView.jsx'), /className="gameArtwork skeletonArtwork"/)
})


test('the list banner uses a soft rounded status surface without the old left bar', () => {
  const banner = block(read('./components/list-view.css'), '.listBanner')
  assert.doesNotMatch(banner, /border-left/)
  assert.match(banner, /border:\s*1px solid color-mix\(/)
  assert.match(banner, /background:\s*color-mix\(/)
  assert.match(banner, /border-radius:\s*14px/)
})

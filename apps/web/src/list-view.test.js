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

test('the list skeleton reserves exactly the real card height', () => {
  const skeleton = block(read('./components/list-view.css'), '.skeletonCard')
  const card = block(read('./mobile-ui.css'), '.card, .miniCard')
  assert.equal(pixels(skeleton, 'min-height'), pixels(card, 'min-height'))
  assert.ok(pixels(skeleton, 'min-height') > 0)
  // The same box around the same 64px artwork: swapping the skeleton for cards must not move the rows.
  assert.equal((skeleton.match(/padding\s*:\s*([^;]+)/) || [])[1]?.trim(), (card.match(/padding\s*:\s*([^;]+)/) || [])[1]?.trim())
  assert.equal((skeleton.match(/gap\s*:\s*([^;]+)/) || [])[1]?.trim(), (card.match(/gap\s*:\s*([^;]+)/) || [])[1]?.trim())
})

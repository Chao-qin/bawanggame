import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { rippleGeometry, rippleHostOf } from './ripple.js'

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

test('the ripple is centred on the pointer and twice the control size', () => {
  const rect = { left: 100, top: 50, width: 120, height: 40 }
  const { size, left, top } = rippleGeometry(rect, 130, 60)
  assert.equal(size, 240)
  assert.equal(left, 130 - 100 - 120)
  assert.equal(top, 60 - 50 - 120)
})

test('a press without coordinates falls back to the centre of the control', () => {
  const rect = { left: 0, top: 0, width: 80, height: 80 }
  const { left, top, size } = rippleGeometry(rect, NaN, undefined)
  assert.equal(size, 160)
  assert.equal(left, 40 - 80)
  assert.equal(top, 40 - 80)
})

test('the host is the closest control and disabled controls are skipped', () => {
  const button = { tag: 'button', disabled: false, getAttribute: () => null }
  const target = { closest: (selector) => (selector.includes('button') ? button : null) }
  assert.equal(rippleHostOf(target), button)
  button.disabled = true
  assert.equal(rippleHostOf(target), null)
  button.disabled = false
  button.getAttribute = (name) => (name === 'aria-disabled' ? 'true' : null)
  assert.equal(rippleHostOf(target), null)
  assert.equal(rippleHostOf({ closest: () => null }), null)
})

test('a control that leaves its own box opts out of the clipped ripple', () => {
  const off = { tag: 'button', disabled: false, getAttribute: () => null, closest: (sel) => (sel === '[data-ripple="off"]' ? {} : null) }
  const target = { closest: (sel) => (sel.includes('button') ? off : null) }
  assert.equal(rippleHostOf(target), null)
})

test('press feedback is tokenised and the reduced-motion tint is defined', () => {
  const css = read('../mobile-ui.css')
  assert.match(css, /--ui-press-scale:\s*\.97/)
  assert.match(css, /--ui-ripple-alpha:\s*\.22/)
  assert.match(css, /\.uiRippleHost \{ position: relative; overflow: hidden; contain: paint; \}/)
  assert.match(css, /@keyframes uiRippleIn/)
  assert.match(css, /\.uiRippleStatic \{/)
})
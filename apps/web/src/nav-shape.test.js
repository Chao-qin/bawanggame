import assert from 'node:assert/strict'
import test from 'node:test'
import { navShapePath } from './components/nav-shape.js'

test('the cradle is one symmetric path around the centre button', () => {
  const path = navShapePath(390)
  // Top edge and the two shoulders, then the arc under the button (26 + 7 radius, centred on 195, 12).
  assert.match(path, /^M0 20 Q0 0 20 0 H148 C156 0 162 4 162 12 A33 33 0 0 0 228 12/)
  assert.match(path, /H370 Q390 0 390 20 V64 H0 Z$/)
})

test('the notch follows the width instead of stretching with it', () => {
  const narrow = navShapePath(320)
  assert.match(narrow, /A33 33 0 0 0 193 12/)
  const wide = navShapePath(767)
  assert.match(wide, /A33 33 0 0 0 416\.5 12/)
})

test('a window too narrow for the notch keeps a plain rounded bar', () => {
  const path = navShapePath(120)
  assert.doesNotMatch(path, /A33/)
  assert.match(path, /^M0 20Q0 0 20 0H100Q120 0 120 20V64H0Z$/)
})

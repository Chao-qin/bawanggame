import test from 'node:test'
import assert from 'node:assert/strict'
import { viewportMode } from './responsive.js'

test('a phone keeps the phone layout in landscape', () => {
  assert.equal(viewportMode(393, 851, true), 'mobile')
  assert.equal(viewportMode(851, 393, true), 'mobile')
  assert.equal(viewportMode(932, 430, true), 'mobile')
  assert.equal(viewportMode(320, 568, true), 'compact')
})

test('tablets and desktop windows are still chosen by width', () => {
  assert.equal(viewportMode(1024, 768, true), 'desktop')
  assert.equal(viewportMode(820, 1180, true), 'tablet')
  assert.equal(viewportMode(1180, 820, true), 'desktop')
  assert.equal(viewportMode(900, 500, false), 'tablet')
  assert.equal(viewportMode(1365, 500, false), 'desktop')
  assert.equal(viewportMode(700, 900, false), 'mobile')
})

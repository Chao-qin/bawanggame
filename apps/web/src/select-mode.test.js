import assert from 'node:assert/strict'
import test from 'node:test'
import { selectMode } from './select-mode.js'

const fakeWindow = (width) => ({
  matchMedia: (query) => ({
    matches: query.includes('767px') ? width <= 767 : query.includes('1023px') ? width <= 1023 : false,
  }),
})

test('selectors split into phone sheet, tablet listbox and desktop listbox', () => {
  assert.equal(selectMode(fakeWindow(390)), 'sheet')
  assert.equal(selectMode(fakeWindow(767)), 'sheet')
  assert.equal(selectMode(fakeWindow(768)), 'pad')
  assert.equal(selectMode(fakeWindow(1023)), 'pad')
  assert.equal(selectMode(fakeWindow(1024)), 'desktop')
  assert.equal(selectMode(fakeWindow(1600)), 'desktop')
  assert.equal(selectMode(null), 'sheet')
})

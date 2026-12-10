import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shouldBlurImeFocus, tapAllowsIme, IME_BLUR_COOLDOWN_MS, IME_TAP_WINDOW_MS } from './flash-ime.js'

test('only a tap inside its window allows the IME', () => {
  assert.equal(tapAllowsIme({ now: 0 }), false)
  assert.equal(tapAllowsIme({ pointerAt: 1000, now: 1000 + IME_TAP_WINDOW_MS - 1 }), true)
  assert.equal(tapAllowsIme({ pointerAt: 1000, now: 1000 + IME_TAP_WINDOW_MS }), false)
  assert.equal(tapAllowsIme({ covered: true, pointerAt: 1000, now: 1100 }), false)
})

test('page load is not a tap, even at time zero', () => {
  assert.equal(shouldBlurImeFocus({ now: 0 }), true)
  assert.equal(shouldBlurImeFocus({ now: IME_TAP_WINDOW_MS - 1 }), true)
})

test('a tap keeps the IME for the tap window only', () => {
  assert.equal(shouldBlurImeFocus({ pointerAt: 1000, now: 1000 + IME_TAP_WINDOW_MS - 1 }), false)
  assert.equal(shouldBlurImeFocus({ pointerAt: 1000, now: 1000 + IME_TAP_WINDOW_MS }), true)
})

test('a recent blur is not fought, but the next focus is', () => {
  assert.equal(shouldBlurImeFocus({ pointerAt: null, blurredAt: 5000, now: 5000 + IME_BLUR_COOLDOWN_MS - 1 }), false)
  assert.equal(shouldBlurImeFocus({ pointerAt: null, blurredAt: 5000, now: 5000 + IME_BLUR_COOLDOWN_MS }), true)
})

test('a sheet that has the keyboard is not fought', () => {
  assert.equal(shouldBlurImeFocus({ covered: true, now: 10_000 }), false)
})

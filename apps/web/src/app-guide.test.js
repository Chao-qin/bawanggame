import assert from 'node:assert/strict'
import test from 'node:test'
import { GUIDE_REASONS, pickGuideReason } from './app-guide.js'

test('offers a first reason about one-tap links and several other real app benefits', () => {
  assert.equal(GUIDE_REASONS[0].key, 'direct')
  assert.match(GUIDE_REASONS[0].body, /链接/)
  assert.ok(GUIDE_REASONS.length >= 6)
  const keys = new Set(GUIDE_REASONS.map((reason) => reason.key))
  assert.equal(keys.size, GUIDE_REASONS.length)
})

test('picks a reason at random and wraps any injected index', () => {
  assert.equal(pickGuideReason(() => 0), GUIDE_REASONS[0])
  assert.equal(pickGuideReason(() => 3), GUIDE_REASONS[3])
  assert.equal(pickGuideReason(GUIDE_REASONS.length), GUIDE_REASONS[0])
  assert.equal(pickGuideReason(-1), GUIDE_REASONS[GUIDE_REASONS.length - 1])
  // Two different random outcomes are allowed to differ: the point is that every open can choose anew.
  assert.notEqual(pickGuideReason(() => 1).key, pickGuideReason(() => 2).key)
})

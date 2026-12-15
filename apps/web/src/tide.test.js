import assert from 'node:assert/strict'
import test from 'node:test'
import { nextSticker, stickersFor, STICKERS, TIDE_RULES, tideBreakdown, tideScore } from './tide.js'

test('tide points are derived with the published rules', () => {
  assert.equal(tideScore({ opens: 5, saves: 2, achievements: 1, weeks: 1, daily: 2 }), 5 + 4 + 3 + 5 + 2)
  assert.deepEqual(tideBreakdown({ opens: 5 }).map((rule) => rule.total), [5, 0, 0, 0, 0])
  assert.equal(TIDE_RULES.reduce((sum, rule) => sum + rule.points, 0), 12)
})

test('negative or missing counts never subtract and never crash', () => {
  assert.equal(tideScore({ opens: -4 }), 0)
  assert.equal(tideScore(), 0)
})

test('stickers unlock at their thresholds and the next one is named', () => {
  assert.deepEqual(stickersFor(29).filter((item) => item.unlocked).map((item) => item.id), ['shell'])
  assert.equal(nextSticker(29).id, 'wave')
  assert.equal(stickersFor(999).every((item) => item.unlocked), true)
  assert.equal(nextSticker(999), null)
  assert.equal(STICKERS.length, 5)
})
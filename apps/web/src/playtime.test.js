import assert from 'node:assert/strict'
import test from 'node:test'
import { addPlaytime, playtimeFor, startPlayClock } from './playtime.js'

function memory(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

function fakeWindow() {
  const doc = new EventTarget()
  doc.visibilityState = 'visible'
  return { doc, win: new EventTarget() }
}

test('visible time is added, hidden time is not', () => {
  const storage = memory()
  let clock = 0
  const { doc, win } = fakeWindow()
  const stop = startPlayClock({ kind: 'j2me', file: 'a.jar', local: false }, { win, doc, now: () => clock, storage })
  clock = 60_000
  doc.visibilityState = 'hidden'
  doc.dispatchEvent(new Event('visibilitychange'))
  clock = 600_000
  doc.visibilityState = 'visible'
  doc.dispatchEvent(new Event('visibilitychange'))
  clock = 660_000
  stop()
  assert.equal(playtimeFor('j2me:server:a.jar', new Date(), storage), 120_000)
})

test('a hidden start does not count until the page shows, and stopping twice is safe', () => {
  const storage = memory()
  let clock = 0
  const { doc, win } = fakeWindow()
  doc.visibilityState = 'hidden'
  const stop = startPlayClock({ kind: 'flash', file: 'b.swf', local: true }, { win, doc, now: () => clock, storage })
  clock = 30_000
  doc.visibilityState = 'visible'
  doc.dispatchEvent(new Event('visibilitychange'))
  clock = 45_000
  stop()
  stop()
  assert.equal(playtimeFor('flash:local:b.swf', new Date(), storage), 15_000)
})

test('playtime accumulates per game and rejects nonsense', () => {
  const storage = memory()
  addPlaytime('a', 1000, new Date(), storage)
  addPlaytime('a', 2000, new Date(), storage)
  addPlaytime('b', -5, new Date(), storage)
  assert.equal(playtimeFor('a', new Date(), storage), 3000)
  assert.equal(playtimeFor('b', new Date(), storage), 0)
})
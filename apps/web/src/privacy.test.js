import assert from 'node:assert/strict'
import test from 'node:test'
import { ANALYTICS_KEY, readAnalytics, writeAnalytics } from './privacy.js'

function harness(initial) {
  const values = new Map(initial ? [[ANALYTICS_KEY, initial]] : [])
  const events = []
  return {
    storage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    win: { CustomEvent: class { constructor(type) { this.type = type } }, dispatchEvent: (event) => events.push(event.type) },
    events,
  }
}

test('reporting is on by default and off only when stored off', () => {
  const { storage } = harness()
  assert.equal(readAnalytics(storage), true)
  assert.equal(readAnalytics({ getItem: () => { throw new Error('blocked') } }), true)
  assert.equal(readAnalytics({ getItem: () => 'off' }), false)
})

test('turning reporting off persists and announces the change', () => {
  const { storage, win, events } = harness()
  assert.equal(writeAnalytics(false, { storage, win }), false)
  assert.equal(storage.getItem(ANALYTICS_KEY), 'off')
  assert.equal(readAnalytics(storage), false)
  assert.deepEqual(events, ['xiaochao:privacy'])
  writeAnalytics(true, { storage, win })
  assert.equal(readAnalytics(storage), true)
})
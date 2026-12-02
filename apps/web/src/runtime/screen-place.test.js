import assert from 'node:assert/strict'
import test from 'node:test'
import { clampZoom, DEFAULT_SCREEN_PLACE, forgetGamePlace, normalizePlace, readScreenPlace, SCREEN_PLACE_EVENT, SCREEN_PLACE_KEY, writeScreenPlace } from './screen-place.js'

const memoryStorage = (initial = {}) => {
  const values = new Map(Object.entries(initial))
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}
const quiet = { dispatchEvent() {} }

test('nothing saved, or something unreadable, is the picture as it fits', () => {
  assert.deepEqual(readScreenPlace('flash', 'a.swf', memoryStorage()), { place: DEFAULT_SCREEN_PLACE, scope: 'all' })
  assert.deepEqual(readScreenPlace('phone', 'b.jar', memoryStorage({ [SCREEN_PLACE_KEY]: '{oops' })), { place: DEFAULT_SCREEN_PLACE, scope: 'all' })
  assert.deepEqual(normalizePlace({ zoom: 'big', x: 9, y: -9 }), { zoom: 1, x: 1, y: -1 })
  assert.equal(clampZoom(0.1), 0.5)
  assert.equal(clampZoom(7), 3)
})

test('a family place covers every game until a game keeps its own', () => {
  const storage = memoryStorage()
  writeScreenPlace('flash', 'a.swf', { place: { zoom: 1.5, x: 0.1, y: 0 }, scope: 'all' }, { storage, target: quiet })
  assert.deepEqual(readScreenPlace('flash', 'b.swf', storage), { place: { zoom: 1.5, x: 0.1, y: 0 }, scope: 'all' })
  writeScreenPlace('flash', 'a.swf', { place: { zoom: 2, x: 0, y: -0.2 }, scope: 'game' }, { storage, target: quiet })
  assert.deepEqual(readScreenPlace('flash', 'a.swf', storage), { place: { zoom: 2, x: 0, y: -0.2 }, scope: 'game' })
  assert.deepEqual(readScreenPlace('flash', 'b.swf', storage).place.zoom, 1.5, 'the other games keep the family place')
  assert.deepEqual(readScreenPlace('phone', 'a.swf', storage).place, DEFAULT_SCREEN_PLACE, 'families are apart')
})

test('a game given back to its family uses the family place again, which it does not change', () => {
  const storage = memoryStorage()
  writeScreenPlace('phone', null, { place: { zoom: 1.2, x: 0, y: 0 }, scope: 'all' }, { storage, target: quiet })
  writeScreenPlace('phone', 'g.jar', { place: { zoom: 2.5, x: 0.3, y: 0.3 }, scope: 'game' }, { storage, target: quiet })
  forgetGamePlace('phone', 'g.jar', { storage, target: quiet })
  assert.deepEqual(readScreenPlace('phone', 'g.jar', storage), { place: { zoom: 1.2, x: 0, y: 0 }, scope: 'all' })
})

test('a save is announced, and a refused one says so', () => {
  const events = []
  assert.equal(writeScreenPlace('flash', 'a', { place: DEFAULT_SCREEN_PLACE, scope: 'game' }, { storage: memoryStorage(), target: { dispatchEvent: (event) => events.push(event.type) } }), true)
  assert.deepEqual(events, [SCREEN_PLACE_EVENT])
  const refusing = { getItem: () => null, setItem: () => { throw new Error('full') } }
  assert.equal(writeScreenPlace('flash', 'a', { place: DEFAULT_SCREEN_PLACE, scope: 'game' }, { storage: refusing, target: quiet }), false)
})

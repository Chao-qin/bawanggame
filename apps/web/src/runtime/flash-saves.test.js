import test from 'node:test'
import assert from 'node:assert/strict'
import { readSaveArea, savedSize, writeSaveArea } from './flash-saves.js'

function storageOf(values) {
  const map = new Map(Object.entries(values))
  return {
    get length() { return map.size },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    keys: () => Object.keys(Object.fromEntries(map)),
    map,
  }
}

// Object.keys(storage) is what the runtime uses; a Map has no enumerable keys.
function enumerable(values) {
  const storage = storageOf(values)
  for (const [key, value] of Object.entries(values)) Object.defineProperty(storage, key, { value, writable: true, enumerable: true })
  return storage
}

const location = { hostname: '127.0.0.1' }

test('a save area is exactly the keys Ruffle keeps for this page’s host', () => {
  const storage = enumerable({
    '127.0.0.1/flash/sample-game.swf/highscore': 'A',
    '127.0.0.1/flash/fruit-madness.swf/level': 'B',
    '127.0.0.2/flash/sample-game.swf/highscore': 'C',
    'xiaochao-tab': 'j2me',
  })
  assert.deepEqual(readSaveArea(storage, location), {
    '127.0.0.1/flash/sample-game.swf/highscore': 'A',
    '127.0.0.1/flash/fruit-madness.swf/level': 'B',
  })
  assert.ok(savedSize(readSaveArea(storage, location)) > 0)
})

test('restoring a save area replaces the host keys and leaves everything else alone', () => {
  const storage = enumerable({
    '127.0.0.1/flash/sample-game.swf/highscore': 'old',
    '127.0.0.1/flash/fruit-madness.swf/level': 'other game',
    'xiaochao-tab': 'j2me',
  })
  assert.equal(writeSaveArea(storage, location, { '127.0.0.1/flash/sample-game.swf/highscore': 'new' }), true)
  assert.equal(storage.map.get('127.0.0.1/flash/sample-game.swf/highscore'), 'new')
  assert.equal(storage.map.has('127.0.0.1/flash/fruit-madness.swf/level'), false)
  assert.equal(storage.map.get('xiaochao-tab'), 'j2me')
})

test('another host’s storage is never written', () => {
  const storage = enumerable({ 'other/flash/x.swf/a': 'keep' })
  assert.equal(writeSaveArea(storage, location, { '127.0.0.1/flash/x.swf/a': 'new' }), true)
  assert.equal(storage.map.get('other/flash/x.swf/a'), 'keep')
  assert.equal(storage.map.get('127.0.0.1/flash/x.swf/a'), 'new')
})
test('a slot for one game only replaces that game’s keys', () => {
  const storage = enumerable({
    '127.0.0.1/flash/sample-game.swf/highscore': 'old',
    '127.0.0.1/flash/fruit-madness.swf/level': 'other game',
    'xiaochao-tab': 'j2me',
  })
  assert.deepEqual(readSaveArea(storage, location, 'sample-game.swf'), { '127.0.0.1/flash/sample-game.swf/highscore': 'old' })
  assert.equal(writeSaveArea(storage, location, { '127.0.0.1/flash/sample-game.swf/highscore': 'new' }, 'sample-game.swf'), true)
  assert.equal(storage.map.get('127.0.0.1/flash/sample-game.swf/highscore'), 'new')
  assert.equal(storage.map.get('127.0.0.1/flash/fruit-madness.swf/level'), 'other game')
  assert.equal(storage.map.get('xiaochao-tab'), 'j2me')
})

test('a locally installed SWF is scoped by its record id even when Ruffle keys come from its blob URL', () => {
  const storage = enumerable({
    'http://127.0.0.1:8080/verify-id/test': 'A',
    '127.0.0.1/flash/other.swf/test': 'B',
  })
  assert.deepEqual(readSaveArea(storage, location, 'verify-id'), { 'http://127.0.0.1:8080/verify-id/test': 'A' })
  assert.equal(writeSaveArea(storage, location, { 'http://127.0.0.1:8080/verify-id/test': 'C' }, 'verify-id'), true)
  assert.equal(storage.map.get('http://127.0.0.1:8080/verify-id/test'), 'C')
  assert.equal(storage.map.get('127.0.0.1/flash/other.swf/test'), 'B')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { clearBlobSaveArea, flashSaveScope, flashScopeOfSlot, hostEntries, localFlashName, readSaveArea, relativeEntries, savedSize, writeSaveArea } from './flash-saves.js'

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

test('a scoped save area stays on this host and matches a whole path segment', () => {
  const storage = enumerable({
    '127.0.0.1/flash/game.swf/test': 'A',
    '127.0.0.1/flash/my-game.swf/test': 'B',
    'other/flash/game.swf/test': 'C',
  })
  assert.deepEqual(readSaveArea(storage, location, 'game.swf'), { '127.0.0.1/flash/game.swf/test': 'A' })
  assert.equal(writeSaveArea(storage, location, { '127.0.0.1/flash/game.swf/test': 'D' }, 'game.swf'), true)
  assert.equal(storage.map.get('127.0.0.1/flash/game.swf/test'), 'D')
  assert.equal(storage.map.get('127.0.0.1/flash/my-game.swf/test'), 'B')
  assert.equal(storage.map.get('other/flash/game.swf/test'), 'C')
})

test('a slot derives its own game scope instead of clearing the host', () => {
  const storage = enumerable({
    '127.0.0.1/flash/sample-game.swf/highscore': 'old',
    '127.0.0.1/flash/fruit-madness.swf/level': 'other game',
  })
  const entries = { '127.0.0.1/flash/sample-game.swf/highscore': 'new' }
  assert.equal(flashScopeOfSlot(entries, location), 'sample-game.swf')
  assert.equal(writeSaveArea(storage, location, entries, flashScopeOfSlot(entries, location)), true)
  assert.equal(storage.map.get('127.0.0.1/flash/sample-game.swf/highscore'), 'new')
  assert.equal(storage.map.get('127.0.0.1/flash/fruit-madness.swf/level'), 'other game')
})

test('a downloaded game gets a stable virtual movie name for its own saves', () => {
  assert.equal(localFlashName('0d6a53d0-3a0d-4c0f-b72d-08ff5c8fe4f9'), 'local-flash-0d6a53d0-3a0d-4c0f-b72d-08ff5c8fe4f9.swf')
  assert.equal(localFlashName('same id'), localFlashName('same id'))
  assert.equal(localFlashName('a/b:c'), 'local-flash-a_b_c.swf')
  assert.equal(flashSaveScope({ file: 'sample-game.swf' }), 'sample-game.swf')
  const id = 'record-1'
  const scope = flashSaveScope({ file: id, local: true })
  assert.equal(scope, localFlashName(id))
  const storage = enumerable({
    '127.0.0.1/local-flash-record-1.swf/highscore': 'A',
    '127.0.0.1/local-flash-record-2.swf/highscore': 'B',
    '/http://127.0.0.1:8080/8a3c1c0c-2a95-4d26-95c3-45d69d61e4cb/highscore': 'old blob save',
  })
  assert.deepEqual(readSaveArea(storage, location, scope), { '127.0.0.1/local-flash-record-1.swf/highscore': 'A' })
  assert.equal(writeSaveArea(storage, location, { '127.0.0.1/local-flash-record-1.swf/highscore': 'C' }, scope), true)
  assert.equal(storage.map.get('127.0.0.1/local-flash-record-1.swf/highscore'), 'C')
  assert.equal(storage.map.get('127.0.0.1/local-flash-record-2.swf/highscore'), 'B')
  assert.equal(storage.map.get('/http://127.0.0.1:8080/8a3c1c0c-2a95-4d26-95c3-45d69d61e4cb/highscore'), 'old blob save')
})

test('the unreachable blob-era save keys of this origin are cleared, others are kept', () => {
  const storage = enumerable({
    '/http://127.0.0.1:8080/8a3c1c0c-2a95-4d26-95c3-45d69d61e4cb/highscore': 'old',
    '/http://127.0.0.1:8080/41d4c4ff-88de-4ce5-8783-66a5ce8b0cf5/SaveTest': 'old too',
    '/http://127.0.0.1:5173/8a3c1c0c-2a95-4d26-95c3-45d69d61e4cb/highscore': 'another port',
    '/https://127.0.0.1:8080/8a3c1c0c-2a95-4d26-95c3-45d69d61e4cb/highscore': 'another scheme',
    '/http://127.0.0.1:8080/not-a-uuid/highscore': 'not a blob key',
    '127.0.0.1/local-flash-record-1.swf/highscore': 'current',
    'xiaochao-tab': 'j2me',
  })
  assert.equal(clearBlobSaveArea(storage, { origin: 'http://127.0.0.1:8080' }), 2)
  assert.deepEqual([...storage.map.keys()], [
    '/http://127.0.0.1:5173/8a3c1c0c-2a95-4d26-95c3-45d69d61e4cb/highscore',
    '/https://127.0.0.1:8080/8a3c1c0c-2a95-4d26-95c3-45d69d61e4cb/highscore',
    '/http://127.0.0.1:8080/not-a-uuid/highscore',
    '127.0.0.1/local-flash-record-1.swf/highscore',
    'xiaochao-tab',
  ])
  assert.equal(clearBlobSaveArea(null, { origin: 'http://127.0.0.1:8080' }), 0)
  assert.equal(clearBlobSaveArea(storage, {}), 0)
})

test('a portable Flash slot strips this host and puts it back on import', () => {
  const entries = {
    '127.0.0.1/flash/game.swf/highscore': 'A',
    '127.0.0.1/flash/game.swf/level': 'B',
    'other/flash/game.swf/highscore': 'C',
  }
  const relative = relativeEntries(entries, location)
  assert.deepEqual(relative, {
    'flash/game.swf/highscore': 'A',
    'flash/game.swf/level': 'B',
    'other/flash/game.swf/highscore': 'C',
  })
  assert.deepEqual(hostEntries({ 'flash/game.swf/highscore': 'A' }, location), {
    '127.0.0.1/flash/game.swf/highscore': 'A',
  })
})

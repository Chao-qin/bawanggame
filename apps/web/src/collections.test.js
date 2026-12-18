import assert from 'node:assert/strict'
import test from 'node:test'
import { addGameToCollection, collectionAsGame, COLLECTIONS_KEY, createCollection, deleteCollection, getCollection, listCollections, removeGameFromCollection, renameCollection } from './collections.js'

function memory(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test('a collection needs a name, trims it and keeps game snapshots once', () => {
  const storage = memory()
  assert.equal(createCollection('  ', [], storage).ok, false)
  const game = { kind: 'j2me', file: 'a.jar', name: '甲', local: true }
  const result = createCollection('  周末必玩  ', [game, game], storage, () => 10)
  assert.equal(result.ok, true)
  assert.equal(result.collection.name, '周末必玩')
  assert.equal(result.collection.games.length, 1)
  assert.equal(listCollections(storage).length, 1)
})

test('games can be added, removed and the collection renamed or deleted', () => {
  const storage = memory()
  const { collection } = createCollection('甲组', [], storage, () => 10)
  addGameToCollection(collection.id, { kind: 'flash', file: 'b.swf', name: '乙', local: false }, storage, () => 20)
  assert.equal(getCollection(collection.id, storage).games.length, 1)
  removeGameFromCollection(collection.id, { kind: 'flash', file: 'b.swf', local: false }, storage)
  assert.equal(getCollection(collection.id, storage).games.length, 0)
  assert.equal(renameCollection(collection.id, '乙组', storage).collection.name, '乙组')
  deleteCollection(collection.id, storage)
  assert.equal(listCollections(storage).length, 0)
})

test('a restored game keeps what it needs to play', () => {
  const storage = memory()
  const { collection } = createCollection('甲组', [{ kind: 'j2me', file: 'a.jar', name: '甲', vendor: '乙', size: 9, local: true, src: '/a' }], storage)
  assert.deepEqual(collectionAsGame(collection.games[0]), { kind: 'j2me', file: 'a.jar', name: '甲', vendor: '乙', size: 9, local: true, src: '/a', iconUrl: null })
  assert.equal(JSON.parse(storage.values.get(COLLECTIONS_KEY))[0].name, '甲组')
})
import assert from 'node:assert/strict'
import test from 'node:test'
import { favoriteAsGame, favoriteKey, FAVORITES_KEY, isFavorite, listFavorites, removeFavorite, toggleFavorite } from './favorites.js'

function memory(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test('a favourite is added once and toggled off again', () => {
  const storage = memory()
  const game = { kind: 'j2me', file: 'a.jar', name: '游戏甲', local: true }
  assert.equal(isFavorite(game, storage), false)
  assert.equal(toggleFavorite(game, storage, () => 10), true)
  assert.equal(isFavorite(game, storage), true)
  assert.equal(listFavorites(storage).length, 1)
  assert.equal(toggleFavorite(game, storage), false)
  assert.equal(listFavorites(storage).length, 0)
})

test('local and server games with the same file stay separate', () => {
  const storage = memory()
  toggleFavorite({ kind: 'flash', file: 'a.swf', local: true }, storage)
  toggleFavorite({ kind: 'flash', file: 'a.swf', local: false }, storage)
  assert.equal(listFavorites(storage).length, 2)
  assert.equal(favoriteKey({ kind: 'flash', file: 'a.swf', local: true }), 'flash:local:a.swf')
  removeFavorite({ kind: 'flash', file: 'a.swf', local: true }, storage)
  assert.deepEqual(listFavorites(storage).map((item) => item.local), [false])
})

test('a restored favourite keeps what is needed to play it', () => {
  const storage = memory()
  toggleFavorite({ kind: 'j2me', file: 'a.jar', name: '甲', vendor: '乙', size: 12, local: true, src: '/x' }, storage)
  const item = listFavorites(storage)[0]
  assert.deepEqual(favoriteAsGame(item), { kind: 'j2me', file: 'a.jar', name: '甲', vendor: '乙', size: 12, local: true, src: '/x', iconUrl: null })
})

test('a corrupt list reads as empty and never throws', () => {
  assert.deepEqual(listFavorites(memory({ [FAVORITES_KEY]: 'nope' })), [])
})
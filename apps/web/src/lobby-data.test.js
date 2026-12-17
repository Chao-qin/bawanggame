import assert from 'node:assert/strict'
import test from 'node:test'
import { catalogPage, catalogSnapshot, gameKeyOf, usableGames } from './lobby-data.js'

test('a catalogue page keeps the query string it was given', () => {
  assert.equal(catalogPage('/__flash/catalog', 3), '/__flash/catalog?page=3')
  assert.equal(catalogPage('/__flash/catalog?query=%E8%B6%85', 2), '/__flash/catalog?query=%E8%B6%85&page=2')
})

test('a game is identified by id, then code, then file', () => {
  assert.equal(gameKeyOf({ id: 7, code: 'C' }), '7')
  assert.equal(gameKeyOf({ code: 'C', file: 'f.swf' }), 'C')
  assert.equal(gameKeyOf({ file: 'f.swf' }), 'f.swf')
  assert.equal(gameKeyOf({ name: '没有键' }), '')
  assert.equal(gameKeyOf(null), '')
})

test('one catalogue page drops malformed and duplicate entries, and keeps entries it cannot compare', () => {
  const list = [
    { id: 1, name: '一' },
    null,
    'x',
    { id: 1, name: '一的副本' },
    { code: 'C', name: '二' },
    { name: '没有键' },
    { name: '没有键 2' },
  ]
  assert.deepEqual(usableGames(list).map((game) => game.name), ['一', '二', '没有键', '没有键 2'])
  assert.deepEqual(usableGames(null), [])
})

test('a snapshot is only kept for the query it belongs to', () => {
  const state = { base: 'base-b', games: [{ id: 1 }], page: 2, pages: 3, total: 30, loading: false }
  assert.equal(catalogSnapshot(state, 'base-a'), null)
  assert.equal(catalogSnapshot({ ...state, games: [] }, 'base-b'), null)
  assert.equal(catalogSnapshot({ ...state, loading: true }, 'base-b'), null)
  assert.equal(catalogSnapshot({ ...state, page: 0 }, 'base-b'), null)
  assert.deepEqual(catalogSnapshot(state, 'base-b'), { base: 'base-b', games: [{ id: 1 }], page: 2, pages: 3, total: 30 })
})
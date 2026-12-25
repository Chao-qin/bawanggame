import assert from 'node:assert/strict'
import test from 'node:test'
import { filterGames, listStatus } from './list.js'

test('search matches name or vendor, trimmed and case-insensitive', () => {
  const games = [{ name: 'Bounce', vendor: 'Nokia' }, { name: '雷电1944', vendor: '某某工作室' }, { name: '无厂商' }]
  assert.deepEqual(filterGames(games, '  nOKIa '), [games[0]])
  assert.deepEqual(filterGames(games, '工作室'), [games[1]])
  assert.deepEqual(filterGames(games, '无'), [games[2]])
  assert.equal(filterGames(games, '   '), games)
})

test('games already loaded outlive loading and errors; a search without a match is empty, not an error', () => {
  const base = { loading: false, error: null, shown: 0, total: 0 }
  assert.equal(listStatus({ ...base, loading: true }), 'loading')
  assert.equal(listStatus({ ...base, error: 'x' }), 'error')
  assert.equal(listStatus(base), 'empty')
  assert.equal(listStatus({ ...base, error: 'x', shown: 3, total: 3 }), 'ready')
  assert.equal(listStatus({ ...base, loading: true, shown: 3, total: 3 }), 'ready')
  assert.equal(listStatus({ ...base, error: 'x', total: 3 }), 'empty')
  assert.equal(listStatus({ ...base, offline: true }), 'offline')
})

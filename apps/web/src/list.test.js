import assert from 'node:assert/strict'
import test from 'node:test'
import { clampPage, filterGames, listStatus, pageCount, pageNumbers } from './list.js'

test('search matches name or vendor, trimmed and case-insensitive', () => {
  const games = [{ name: 'Bounce', vendor: 'Nokia' }, { name: '雷电1944', vendor: '某某工作室' }, { name: '无厂商' }]
  assert.deepEqual(filterGames(games, '  nOKIa '), [games[0]])
  assert.deepEqual(filterGames(games, '工作室'), [games[1]])
  assert.deepEqual(filterGames(games, '无'), [games[2]])
  assert.equal(filterGames(games, '   '), games)
})

test('a page is clamped when the list shrinks and an empty list has one page', () => {
  assert.equal(pageCount(0), 1)
  assert.equal(pageCount(24), 1)
  assert.equal(pageCount(25), 2)
  assert.equal(clampPage(5, pageCount(30)), 2)
  assert.equal(clampPage(0, 3), 1)
})

test('page buttons always include the first, current and last page, with gaps only over skipped pages', () => {
  assert.deepEqual(pageNumbers(1, 1), [1])
  assert.deepEqual(pageNumbers(1, 28), [1, 2, null, 28])
  assert.deepEqual(pageNumbers(14, 28), [1, null, 13, 14, 15, null, 28])
  assert.deepEqual(pageNumbers(3, 4), [1, 2, 3, 4])
  for (let page = 1; page <= 9; page += 1) {
    const numbers = pageNumbers(page, 9).filter(Boolean)
    assert.ok([1, page, 9].every((value) => numbers.includes(value)))
    assert.deepEqual(numbers, [...new Set(numbers)].sort((a, b) => a - b))
  }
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

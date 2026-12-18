import assert from 'node:assert/strict'
import test from 'node:test'
import { packStoreCards } from './store-masonry.js'

test('a short second column gets the next two games, without moving the existing page', () => {
  const first = packStoreCards([230, 100], 2, 12)
  const more = packStoreCards([230, 100, 85, 105], 2, 12)
  assert.deepEqual(more.positions.slice(0, 2), first.positions)
  assert.deepEqual(more.positions.slice(2), [{ column: 1, top: 112 }, { column: 1, top: 209 }])
  assert.equal(more.height, 314)
})

test('the sentinel follows the tallest lane at any width, even if the last item is shorter', () => {
  for (const columns of [2, 3, 4, 5]) {
    const heights = [325.5, 98, 103, 91]
    const { positions, height } = packStoreCards(heights, columns, 10)
    assert.equal(height, 325.5)
    const ends = Array(columns).fill(0)
    positions.forEach(({ column, top }, index) => {
      assert.equal(top, Math.min(...ends))
      assert.equal(top, ends[column])
      ends[column] = top + heights[index] + 10
    })
  }
  assert.equal(packStoreCards([], 2, 12).height, 0)
})

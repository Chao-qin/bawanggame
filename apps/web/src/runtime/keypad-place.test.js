import test from 'node:test'
import assert from 'node:assert/strict'
import { clampMove, HANDLE, handlePlace, scaledBox } from './keypad-place.js'

const area = { left: 0, top: 66, width: 390, height: 778 }
// A phone keypad as wide as the screen, at the bottom.
const piece = { left: 6, top: 440, width: 378, height: 400 }
const at = ([x, y], box = piece) => ({ left: box.left + x, top: box.top + y, right: box.left + x + box.width, bottom: box.top + y + box.height })

test('a keypad as wide as the screen still moves every way', () => {
  const [left] = clampMove([-9999, 0], piece, area)
  const [right] = clampMove([9999, 0], piece, area)
  assert.ok(left < -200 && right > 200, `${left} ${right}`)
  const [, up] = clampMove([0, -9999], piece, area)
  const [, down] = clampMove([0, 9999], piece, area)
  assert.ok(at([0, up]).top < area.top, 'past the top edge')
  assert.ok(at([0, down]).bottom > area.top + area.height, 'past the bottom edge')
})

test('in every corner a good part of the piece, and the whole handle, stays on the stage', () => {
  for (const box of [piece, { left: 100, top: 300, width: 120, height: 90 }, { left: 0, top: 70, width: 40, height: 30 }]) {
    for (const x of [-9999, 0, 9999]) {
      for (const y of [-9999, 0, 9999]) {
        const move = clampMove([x, y], box, area)
        const seen = at(move, box)
        const width = Math.min(seen.right, area.left + area.width) - Math.max(seen.left, area.left)
        const height = Math.min(seen.bottom, area.top + area.height) - Math.max(seen.top, area.top)
        assert.ok(width >= Math.min(box.width, 72) - 0.01 && height >= Math.min(box.height, 72) - 0.01, `${x},${y}: ${width}x${height}`)
        const handle = handlePlace(move, box, area)
        assert.ok(handle.left >= area.left && handle.left + HANDLE.width <= area.left + area.width && handle.top >= area.top && handle.top + HANDLE.height <= area.top + area.height)
      }
    }
  }
})

test('a move that is fine is kept, and the handle sits above the keys', () => {
  assert.deepEqual(clampMove([10, -20], piece, area), [10, -20])
  assert.equal(handlePlace([0, 0], piece, area).top, piece.top - HANDLE.height - 4)
})

test('a stage smaller than the piece keeps it in reach', () => {
  const small = { left: 0, top: 0, width: 60, height: 40 }
  const seen = at(clampMove([9999, 9999], piece, small))
  assert.ok(seen.left <= 0 && seen.right >= 60 && seen.top <= 0 && seen.bottom >= 40)
})

test('a scaled piece grows from its origin', () => {
  const box = { left: 100, top: 100, width: 200, height: 100 }
  assert.deepEqual(scaledBox(box, 0.5, 'center bottom'), { left: 150, top: 150, width: 100, height: 50 })
  assert.deepEqual(scaledBox(box, 0.5, 'right center'), { left: 200, top: 125, width: 100, height: 50 })
})

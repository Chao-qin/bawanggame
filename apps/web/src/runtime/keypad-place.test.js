import test from 'node:test'
import assert from 'node:assert/strict'
import { clampMove, HANDLE, handlePlace, ownPlace, scaledBox } from './keypad-place.js'
import { SCALE_RANGE } from './keypad-prefs.js'
import { keyBoxes } from '../keyboard/layouts.js'
import { keypadPieces, SCREEN_KEYPADS } from '../keyboard/system.js'

const SCREENS = [[390, 844], [320, 568], [844, 390], [667, 375], [1280, 800]]
const inset = { left: 8, right: 8, bottom: 8 }
const moved = (box, [x, y]) => ({ ...box, left: box.left + x, top: box.top + y })
const seen = (box, area) => [
  Math.min(box.left + box.width, area.left + area.width) - Math.max(box.left, area.left),
  Math.min(box.top + box.height, area.top + area.height) - Math.max(box.top, area.top),
]
const overlap = (a, b) => seen(a, b).every((length) => length > 0.01)
const inside = (box, area) => box.left >= area.left - 0.01 && box.top >= area.top - 0.01 && box.left + box.width <= area.left + area.width + 0.01 && box.top + box.height <= area.top + area.height + 0.01

test('every piece, wherever it is dragged and whatever its size, keeps a key on the stage and its handle pressable', () => {
  for (const [width, height] of SCREENS) {
    const layer = { width, height }
    const upright = height > width
    const area = upright ? { left: 0, top: 66, width, height: height - 66 } : { left: 56, top: 0, width: width - 56, height }
    const toolbar = upright ? [] : [{ left: 56 + (width - 56) / 2 - 200, top: 10, width: 400, height: 50 }, { left: 8, top: 8, width: 40, height: 44 }]
    for (const keypad of SCREEN_KEYPADS) {
      const pieces = keypadPieces(keypad.id, upright ? 'portrait' : 'landscape')
      for (const scale of [0.6, 1, 1.6]) {
        for (const x of [-9999, 0, 9999]) {
          for (const y of [-9999, 0, 9999]) {
            const handles = []
            for (const { part, layout } of pieces) {
              const { ratio, keys } = keyBoxes(layout)
              const piece = scaledBox(ownPlace(part, ratio, layer, inset), scale, part)
              const move = clampMove([x, y], piece, area, keys)
              const box = moved(piece, move)
              const name = `${keypad.id} ${part} ${width}x${height} @${scale} ${x},${y}`
              assert.ok(keys.some((key) => {
                const [w, h] = seen({ left: box.left + key.left * box.width, top: box.top + key.top * box.height, width: key.width * box.width, height: key.height * box.height }, area)
                return w >= Math.min(39.9, key.width * box.width - 0.1) && h >= Math.min(39.9, key.height * box.height - 0.1)
              }), `${name}: a key is seen`)
              const handle = { ...handlePlace(move, piece, area, [...toolbar, ...handles]), width: HANDLE.width, height: HANDLE.height }
              assert.ok(inside(handle, area), `${name}: handle on the stage`)
              assert.ok(![...toolbar, ...handles].some((other) => overlap(handle, other)), `${name}: nothing over the handle`)
              handles.push(handle)
            }
          }
        }
      }
    }
  }
})

const area = { left: 0, top: 66, width: 390, height: 778 }
const piece = { left: 6, top: 440, width: 378, height: 400 }

test('a keypad as wide as the screen still moves every way, past every edge', () => {
  const at = (x, y) => moved(piece, clampMove([x, y], piece, area))
  assert.ok(at(-9999, 0).left < -200)
  assert.ok(at(9999, 0).left + piece.width > area.width + 200)
  assert.ok(at(0, -9999).top < area.top)
  assert.ok(at(0, 9999).top + piece.height > area.top + area.height)
})

test('a corner without keys does not count as a part of the piece', () => {
  const half = { left: 0, top: 0, width: 200, height: 200 }
  const diagonal = [{ left: 0, top: 0.5, width: 0.5, height: 0.5 }, { left: 0.5, top: 0, width: 0.5, height: 0.5 }]
  const stage = { left: 0, top: 0, width: 800, height: 400 }
  const box = moved(half, clampMove([9999, 9999], half, stage, diagonal))
  const keys = diagonal.map((key) => seen({ left: box.left + key.left * 200, top: box.top + key.top * 200, width: 100, height: 100 }, stage))
  assert.ok(keys.some(([w, h]) => w >= 40 && h >= 40), JSON.stringify(keys))
})

test('a move that is fine is kept, and the handle sits above the keys', () => {
  assert.deepEqual(clampMove([10, -20], piece, area), [10, -20])
  assert.equal(handlePlace([0, 0], piece, area).top, piece.top - HANDLE.height - HANDLE.gap)
})

test('a stage smaller than the piece keeps it in reach', () => {
  const small = { left: 0, top: 0, width: 60, height: 40 }
  const box = moved(piece, clampMove([9999, 9999], piece, small))
  assert.ok(box.left <= 0 && box.left + box.width >= 60 && box.top <= 0 && box.top + box.height >= 40)
})

test('a piece stands at its own place, as large as its keys, and grows from there', () => {
  const layer = { width: 390, height: 844 }
  assert.deepEqual(ownPlace('full', 2, layer, inset), { left: 8, top: 844 - 8 - 187, width: 374, height: 187 })
  const right = ownPlace('right', 1, { width: 844, height: 390 }, inset)
  assert.ok(Math.abs(right.left + right.width - 836) < 0.01 && Math.abs(right.top * 2 + right.height - 390) < 0.01)
  const box = { left: 100, top: 100, width: 200, height: 100 }
  assert.deepEqual(scaledBox(box, 0.5, 'full'), { left: 150, top: 150, width: 100, height: 50 })
  assert.deepEqual(scaledBox(box, 0.5, 'right'), { left: 200, top: 125, width: 100, height: 50 })
})

test('floating gamepad pieces stand at the bottom corners and grow upward', () => {
  const portrait = { width: 390, height: 844 }
  const left = ownPlace('left', 1, portrait, inset, true)
  const right = ownPlace('right', 0.9, portrait, inset, true)
  assert.equal(left.left, 8)
  assert.equal(right.left + right.width, 382)
  assert.ok(Math.abs(left.top + left.height - 836) < 0.01)
  assert.ok(Math.abs(right.top + right.height - 836) < 0.01)
  assert.ok(left.width > portrait.width * 0.4, 'a thumb piece is wider than a landscape side half')
  const box = { left: 10, top: 100, width: 100, height: 100 }
  assert.deepEqual(scaledBox(box, 1.5, 'left', true), { left: 10, top: 50, width: 150, height: 150 })
  assert.deepEqual(scaledBox(box, 1.5, 'right', true), { left: -40, top: 50, width: 150, height: 150 })
  const landscape = ownPlace('right', 1, { width: 844, height: 390 }, inset, true)
  assert.ok(landscape.top + landscape.height <= 382 + 0.01)
  assert.ok(landscape.width <= 340)
})

test('corner pieces fit the largest scale between the top and bottom insets', () => {
  for (const [width, height] of SCREENS) {
    const layer = { width, height }
    const safe = { left: 8, right: 8, top: 12, bottom: 8 }
    for (const ratio of [1, 4.7 / 5.8, 4.7 / 4.5]) {
      for (const part of ['left', 'right']) {
        const box = ownPlace(part, ratio, layer, safe, true)
        const scaled = scaledBox(box, SCALE_RANGE.max, part, true)
        assert.ok(scaled.top >= safe.top - 0.01, `${part} ${ratio} ${width}x${height}: top ${scaled.top}`)
        assert.ok(scaled.top + scaled.height <= height - safe.bottom + 0.01, `${part} ${ratio} ${width}x${height}: bottom`)
      }
    }
  }
})

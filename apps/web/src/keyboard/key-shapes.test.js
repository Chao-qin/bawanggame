import assert from 'node:assert/strict'
import test from 'node:test'
import { cornerPath, keyHitShape, layoutHitShapes } from './key-shapes.js'
import { hitTest } from './hit-test.js'
import { KEYBOARD_LAYOUTS, T9_PORTRAIT_DIGITS } from './layouts.js'

const layout = (id) => KEYBOARD_LAYOUTS.find((item) => item.id === id)

// The path is a single closed polygon of M/L commands, so its points are enough for a point-in-polygon test.
function pathPoints(d) {
  const values = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) || []
  return Array.from({ length: values.length / 2 }, (_, index) => [values[index * 2], values[index * 2 + 1]])
}

function insidePolygon(points, x, y) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]
    const [xj, yj] = points[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Whether a shape descriptor covers (x, y). Rects are half-open, like hit-test.js's `contains`. */
export function shapeContains(shape, x, y) {
  if (shape.type === 'circle') return Math.hypot(x - shape.cx, y - shape.cy) <= shape.r
  if (shape.type === 'path') return insidePolygon(pathPoints(shape.d), x, y)
  return x >= shape.x && x < shape.x + shape.width && y >= shape.y && y < shape.y + shape.height
}

test('every key has its drawn shape: rect, wheel circle, or the corner block with its arc cut', () => {
  for (const item of KEYBOARD_LAYOUTS) {
    const shapes = layoutHitShapes(item)
    assert.equal(shapes.length, item.keys.length, item.id)
    shapes.forEach((shape, index) => {
      const key = item.keys[index]
      if (key.shape === 'wheel') {
        assert.equal(shape.type, 'circle', `${item.id}/${key.id}`)
        assert.equal(shape.cx, key.x + key.width / 2)
        assert.equal(shape.cy, key.y + key.height / 2)
        assert.equal(shape.r, Math.min(key.width, key.height) / 2)
      } else if (key.shape === 'corner') {
        assert.equal(shape.type, 'path', `${item.id}/${key.id}`)
        assert.match(shape.d, /^M-?[\d.]+ -?[\d.]+L/)
        assert.match(shape.d, /Z$/)
      } else {
        assert.deepEqual(shape, { type: 'rect', x: key.x, y: key.y, width: key.width, height: key.height }, `${item.id}/${key.id}`)
      }
    })
  }
})

test('a corner key covers its visible corner and not the arc cut out of it', () => {
  const t9 = layout('t9-portrait')
  const choice = t9.keys.find((key) => key.id === 'choice')
  const shape = keyHitShape(choice)
  const { outer, inner, arc } = cornerPath(choice)
  const points = pathPoints(shape.d)
  assert.deepEqual(points[0], [outer.x, outer.y])
  assert.deepEqual(points[1], [inner.x, outer.y])
  // Away from the wheel: inside. Near the cut-away inner corner: outside.
  assert.equal(shapeContains(shape, 0.6, 0.4), true)
  assert.equal(shapeContains(shape, inner.x - 0.08, inner.y - 0.08), false)
  // The path closes along the last outer edge; every point before it sits on the wheel's circle, so the cut follows
  // the drawn rim.
  assert.deepEqual(points.at(-1), [outer.x, inner.y])
  for (const [x, y] of points.slice(2, -1)) {
    assert.ok(Math.abs(Math.hypot(x - arc.cx, y - arc.cy) - arc.radius) < 1e-3, `${x},${y}`)
  }
})

test('the blank gaps between keys belong to no key at all', () => {
  const t9 = layout('t9-portrait')
  const shapes = layoutHitShapes(t9)
  const { y, height } = T9_PORTRAIT_DIGITS
  const gapY = y - 0.01
  const gapX = T9_PORTRAIT_DIGITS.stepX - 0.05
  const point = [gapX, gapY]
  assert.equal(hitTest(t9, point[0], point[1]).keyId, null)
  assert.equal(shapes.some((shape) => shapeContains(shape, point[0], point[1])), false)
  // A gap between two digit keys, below the navigation area.
  const digitGap = [T9_PORTRAIT_DIGITS.width + 0.05, y + height / 2]
  assert.equal(hitTest(t9, digitGap[0], digitGap[1]).keyId, null)
  assert.equal(shapes.some((shape) => shapeContains(shape, digitGap[0], digitGap[1])), false)
})

// The corner path samples the arc with chords; within a chord's sagitta of the true circle the two regions may differ
// by a hair. That is smaller than a finger and inside the wheel's drawn rim, so the test skips those samples.
const nearCornerArc = (item, x, y, tolerance = 0.03) => item.keys.some((key) => key.shape === 'corner' && key.arc
  && Math.abs(Math.hypot(x - key.arc.cx, y - key.arc.cy) - key.arc.radius) < tolerance)

test('shape membership agrees with hit-test.js at every key centre and across a sampled grid', () => {
  for (const item of KEYBOARD_LAYOUTS) {
    const shapes = layoutHitShapes(item)
    // The grid is offset from the layouts' half/quarter-unit edges, so a sample is not on a boundary.
    for (let x = 0.13; x < 32; x += 0.37) {
      for (let y = 0.13; y < 32; y += 0.37) {
        const hit = hitTest(item, x, y).keyId
        const covered = shapes.some((shape) => shapeContains(shape, x, y))
        if ((hit !== null) !== covered && nearCornerArc(item, x, y)) continue
        assert.equal(covered, hit !== null, `${item.id} at ${x},${y} (hit ${hit})`)
      }
    }
  }
})

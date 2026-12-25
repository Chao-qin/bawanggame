import assert from 'node:assert/strict'
import test from 'node:test'
import { computeDisplayBox, contentToScreen, flashDisplayBox, normalizeDisplaySettings, screenToContent } from './display-host.js'

const container = { width: 400, height: 300 }
const content = { width: 160, height: 144 }

test('aspect keeps the source ratio and centres inside the stage', () => {
  const box = computeDisplayBox({ container, content })
  // The fitted box is height-limited: 300 high, 333.33 wide.
  assert.ok(Math.abs(box.height - 300) < 0.001)
  assert.ok(Math.abs(box.width - 333.333) < 0.01)
  assert.ok(Math.abs(box.left - 33.333) < 0.01)
  assert.equal(box.top, 0)
})

test('integer snaps to whole multiples and falls back to aspect when it cannot fit', () => {
  const small = computeDisplayBox({ container, content: { width: 80, height: 72 }, mode: 'integer' })
  assert.equal(small.width, 320)
  assert.equal(small.height, 288)
  assert.equal(small.scale, 4)
  const big = computeDisplayBox({ container, content: { width: 800, height: 600 }, mode: 'integer' })
  assert.ok(big.width <= container.width && big.height <= container.height)
})

test('fit stretches and fill covers', () => {
  const fit = computeDisplayBox({ container, content, mode: 'fit' })
  assert.deepEqual([fit.width, fit.height], [400, 300])
  const fill = computeDisplayBox({ container, content, mode: 'fill' })
  assert.ok(fill.width >= container.width && fill.height >= container.height)
})

test('an explicit aspect changes the fitted content ratio', () => {
  const box = computeDisplayBox({ container, content, aspect: '16:9' })
  assert.ok(Math.abs(box.width / box.height - 16 / 9) < 0.001)
  assert.equal(box.width, 400)
})

test('rotation swaps the usable axes and the touch transform round-trips', () => {
  const box = computeDisplayBox({ container: { width: 400, height: 300 }, content, rotation: 90 })
  assert.equal(box.rotation, 90)
  const point = screenToContent({ x: 100, y: 100 }, box, 90)
  const back = contentToScreen(point, box, 90)
  assert.ok(Math.abs(back.x - 100) < 0.001)
  assert.ok(Math.abs(back.y - 100) < 0.001)
})

test('display settings normalise to supported values', () => {
  assert.deepEqual(normalizeDisplaySettings({ mode: 'fill', aspect: '4:3', filter: 'crt', rotation: 270, fullscreen: 1 }), {
    mode: 'fill', aspect: '4:3', filter: 'crt', rotation: 270, fullscreen: true,
  })
  assert.deepEqual(normalizeDisplaySettings({ mode: 'nope', aspect: 'x', filter: 'x', rotation: 45 }).mode, 'aspect')
})
test('the Flash stage box matches the existing player box in every fit and place case', async () => {
  const { flashPlayerBox } = await import('./flash-player-box.js')
  const container = { width: 400, height: 600 }
  const movie = { width: 800, height: 600 }
  for (const fit of ['contain', 'width', 'height']) {
    for (const place of [{ zoom: 1, x: 0, y: 0 }, { zoom: 2, x: 0, y: 0 }, { zoom: 1, x: 0.25, y: -0.5 }]) {
      const expected = flashPlayerBox(fit, container, movie, place)
      const actual = flashDisplayBox(fit, container, movie, place)
      assert.deepEqual(actual, expected, `${fit} ${JSON.stringify(place)}`)
    }
  }
})

test('the DisplayHost stage override is opt-in', async () => {
  const { DISPLAY_HOST_KEY, displayHostEnabled } = await import('./use-display-host-stage.js')
  const storage = (value) => ({ getItem: (key) => (key === DISPLAY_HOST_KEY ? value : null) })
  assert.equal(displayHostEnabled(storage('on')), true)
  assert.equal(displayHostEnabled(storage('off')), false)
  assert.equal(displayHostEnabled(storage(null)), false)
  assert.equal(displayHostEnabled({ getItem() { throw new Error('denied') } }), false)
})

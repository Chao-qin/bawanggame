import test from 'node:test'
import assert from 'node:assert/strict'
import { observeResize } from './observe-resize.js'

test('falls back to layout events after layout when ResizeObserver is unavailable', () => {
  const listeners = new Map()
  const scheduled = []
  const win = {
    // no ResizeObserver
    requestAnimationFrame: (cb) => { scheduled.push(cb); return 1 },
    addEventListener(type, fn) { listeners.set(type, fn) },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type) },
  }
  let calls = 0
  const disconnect = observeResize([{}, {}], () => { calls++ }, { win })
  assert.ok(listeners.has('resize'))
  assert.ok(listeners.has('xiaochao:viewportchange'))
  // toolbar-only change: no window resize from the browser, but the app announces layout
  listeners.get('xiaochao:viewportchange')()
  assert.equal(scheduled.length, 1)
  scheduled.shift()()
  assert.equal(calls, 1)
  disconnect()
  assert.equal(listeners.size, 0)
})

test('uses ResizeObserver when available', () => {
  const observed = []
  class FakeRO {
    constructor(cb) { this.cb = cb }
    observe(node) { observed.push(node) }
    disconnect() { this.disconnected = true }
  }
  const win = { ResizeObserver: FakeRO }
  const node = {}
  let calls = 0
  const disconnect = observeResize(node, () => { calls++ }, { win })
  assert.deepEqual(observed, [node])
  disconnect()
})

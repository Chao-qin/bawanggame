import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const nokia = readFileSync(new URL('./kernel/midp/device_control.js', import.meta.url), 'utf8')
const mrp = readFileSync(new URL('../mrp/mrp-runtime.js', import.meta.url), 'utf8')

/** The page's vibration channel, or without one a browser that can vibrate. */
function createPage({ channel = true } = {}) {
  const calls = []
  const window = channel ? { __XIAOCHAO_RUMBLE__: { start: (ms, level) => calls.push([ms, level]), stop: () => calls.push('stop') } } : {}
  return { calls, window, navigator: { vibrate: (ms) => { calls.push(ms); return true } } }
}

function loadNokia(page) {
  const Native = {}
  vm.runInNewContext(nokia, {
    ...page, Native,
    J2ME: { longToNumber: (low) => low },
    $: { newIllegalArgumentException: () => new Error('IllegalArgumentException') },
  })
  return {
    start: (freq, ms) => Native['com/nokia/mid/ui/DeviceControl.startVibra.(IJ)V'](0, freq, ms, 0),
    stop: () => Native['com/nokia/mid/ui/DeviceControl.stopVibra.()V'](0),
  }
}

test('Nokia DeviceControl: the frequency is the level', () => {
  const page = createPage()
  const control = loadNokia(page)
  control.start(100, 300)
  control.start(25, 9000)
  control.stop()
  control.start(0, 300)
  assert.deepEqual(page.calls, [[300, 1], [9000, 0.25], 'stop', 'stop'])
})

test('Nokia DeviceControl: invalid arguments throw before anything vibrates or stops', () => {
  const page = createPage()
  const control = loadNokia(page)
  for (const [freq, ms] of [[-1, 100], [101, 100], [50, -1], [0, -1]]) assert.throws(() => control.start(freq, ms), /IllegalArgument/)
  assert.deepEqual(page.calls, [])
})

test('Nokia DeviceControl uses the Vibration API when the page has no channel, and works without one', () => {
  const page = createPage({ channel: false })
  const control = loadNokia(page)
  control.start(50, 300)
  control.stop()
  assert.deepEqual(page.calls, [300, 0])
  const silent = loadNokia({ window: {}, navigator: {} })
  silent.start(50, 300)
  silent.stop()
})

/** mrp-runtime.js on stubs, with the timers it runs. */
function loadMrp(page) {
  const timers = new Map()
  let next = 1
  // Stands in for every element and helper the runtime touches while it loads.
  const stub = () => new Proxy(function () {}, { get: (target, key) => (key === Symbol.toPrimitive ? () => 1 : target[key] ?? (target[key] = stub())), set: (target, key, value) => { target[key] = value; return true }, apply: () => stub() })
  const canvas = { style: {}, getContext: () => ({}) }
  Object.assign(page.window, { addEventListener() {}, location: { search: '' } })
  vm.runInNewContext(mrp, {
    ...page, canvas, URLSearchParams, Date, decodeURIComponent,
    location: page.window.location,
    document: { getElementById: (id) => (id === 'canvas' ? canvas : stub()), body: { dataset: {} } },
    TouchLayout: stub(), Touchpad: stub(), MidiPlayer: stub(),
    setInterval: (run) => { timers.set(next, run); return next++ },
    clearInterval: (id) => timers.delete(id),
    setTimeout() {},
  })
  return { timers, canvas, start: (ms) => page.window.js_startShake(ms), stop: () => page.window.js_stopShake() }
}

test('MRP shake vibrates, and stopping it ends the vibration and the visual shake', () => {
  const page = createPage()
  const shake = loadMrp(page)
  shake.start(800)
  assert.deepEqual(page.calls, [[800, 1]])
  for (const run of shake.timers.values()) run()
  assert.notEqual(shake.canvas.style.marginLeft, '')
  shake.stop()
  assert.deepEqual(page.calls, [[800, 1], 'stop'])
  assert.equal(shake.timers.size, 0)
  assert.equal(shake.canvas.style.marginLeft, '')
})

test('MRP shake: a second shake replaces the first', () => {
  const page = createPage()
  const shake = loadMrp(page)
  shake.start(800)
  shake.start(800)
  assert.equal(shake.timers.size, 1)
  shake.stop()
  assert.equal(shake.timers.size, 0)
})

test('MRP shake uses the Vibration API when the page has no channel', () => {
  const page = createPage({ channel: false })
  const shake = loadMrp(page)
  shake.start(800)
  shake.stop()
  assert.deepEqual(page.calls, [800, 0])
})

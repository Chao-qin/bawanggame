import assert from 'node:assert/strict'
import test from 'node:test'
import { installRumble, readRumble, RUMBLE_EVENT, rumbleSupport, startRumble, stopRumble, testRumble, writeRumble } from './rumble.js'

const settle = () => new Promise((resolve) => setImmediate(resolve))

function eventTarget() {
  const listeners = {}
  return {
    addEventListener: (type, run) => (listeners[type] ||= []).push(run),
    dispatchEvent: (event) => { for (const run of listeners[event.type] || []) run(event); return true },
  }
}

/** This document with its gamepads and phone. `calls` is everything that reached them. */
function page(t, { pads = [], host = null, prefs } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const calls = []
  const values = new Map(prefs ? [['xiaochao.rumble.v1', JSON.stringify(prefs)]] : [])
  const win = {
    ...eventTarget(),
    document: { ...eventTarget(), hidden: false },
    navigator: {
      getGamepads: () => pads.map((pad) => pad && pad(calls)),
      vibrate: (ms) => { calls.push(['phone', ms]); return true },
    },
    __XIAOCHAO_RN_HOST__: host && { haptic() {}, send: (type, payload) => { calls.push([type, payload]); return host.accepts } },
  }
  win.parent = win
  const before = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage }
  const install = (values) => { for (const [name, value] of Object.entries(values)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }) }
  install({ window: win, document: win.document, localStorage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) } })
  t.after(() => { stopRumble(); install(before) })
  return { win, calls, taken: () => calls.splice(0) }
}

const actuatorPad = (id = 'pad', answer = () => Promise.resolve('complete')) => (calls) => ({
  id,
  vibrationActuator: {
    playEffect: (type, effect) => { calls.push([id, type, effect.duration, effect.strongMagnitude, effect.weakMagnitude]); return answer() },
    reset: () => { calls.push([id, 'reset']); return answer() },
  },
})
const pulsePad = (calls) => ({ id: 'pulse', hapticActuators: [{ pulse: (value, ms) => { calls.push(['pulse', value, ms]); return Promise.resolve(true) } }] })
const plainPad = () => ({ id: 'plain', vibrationActuator: null })

test('a gamepad that can rumble gets the vibration, at the player\'s strength, and the phone stays still', (t) => {
  const { taken } = page(t, { pads: [null, plainPad, actuatorPad()], prefs: { strength: 0.4 } })
  startRumble(300, { level: 0.5 })
  assert.deepEqual(taken(), [['pad', 'dual-rumble', 300, 0.2, 0.2]])
  stopRumble()
  assert.deepEqual(taken(), [['pad', 'reset']])
})

test('the older pulse interface works too', (t) => {
  const { taken } = page(t, { pads: [pulsePad], prefs: { strength: 1 } })
  startRumble(300)
  assert.deepEqual(taken(), [['pulse', 1, 300]])
  stopRumble()
  assert.equal(taken()[0][1], 0)
})

test('a gamepad only the parent window sees is used', (t) => {
  const { win, taken } = page(t)
  const calls = []
  win.parent = { navigator: { getGamepads: () => [actuatorPad()(calls)] } }
  win.parent.parent = win.parent
  startRumble(300)
  assert.equal(calls.length, 1)
  assert.deepEqual(taken(), [])
})

test('without such a gamepad the phone vibrates, unless that is off', (t) => {
  const { taken } = page(t, { pads: [plainPad] })
  startRumble(300)
  assert.deepEqual(taken(), [['phone', 300]])
  stopRumble()
  assert.deepEqual(taken(), [['phone', 0]])
  writeRumble({ phone: false })
  startRumble(300)
  stopRumble()
  assert.deepEqual(taken(), [])
})

test('in the app the host vibrates and stops', (t) => {
  const { taken } = page(t, { host: { accepts: true } })
  startRumble(300)
  stopRumble()
  assert.deepEqual(taken(), [['haptic', { duration: 300, game: true }], ['haptic', { duration: 0, game: true }]])
})

test('switched off, hidden, or asked for nothing: nothing vibrates', (t) => {
  const { win, taken } = page(t, { pads: [actuatorPad()] })
  startRumble(0)
  startRumble(-5)
  startRumble(Number.NaN)
  startRumble(300, { level: 0 })
  win.document.hidden = true
  startRumble(300)
  win.document.hidden = false
  writeRumble({ enabled: false })
  startRumble(300)
  testRumble()
  assert.deepEqual(taken(), [])
})

test('a long vibration is continued in parts of at most five seconds', (t) => {
  const { taken } = page(t, { pads: [actuatorPad()] })
  startRumble(12_000)
  t.mock.timers.tick(4999)
  assert.deepEqual(taken().map((call) => call[2]), [5000])
  t.mock.timers.tick(1)
  t.mock.timers.tick(5000)
  t.mock.timers.tick(60_000)
  assert.deepEqual(taken().map((call) => call[2]), [5000, 2000])
  stopRumble()
  assert.deepEqual(taken(), [], 'a vibration that ended needs no stop')
})

test('a vibration moves to the phone when its gamepad goes away', (t) => {
  const pads = [actuatorPad()]
  const { taken } = page(t, { pads })
  startRumble(8000)
  pads.length = 0
  t.mock.timers.tick(5000)
  assert.deepEqual(taken().map((call) => [call[0], call.at(-1)]), [['pad', 0.7], ['phone', 3000]])
})

test('stopping cancels the parts still to come', (t) => {
  const { taken } = page(t, { pads: [actuatorPad()] })
  startRumble(60_000)
  stopRumble()
  taken()
  t.mock.timers.tick(60_000)
  assert.deepEqual(taken(), [])
})

test('a new vibration replaces the running one', (t) => {
  const { taken } = page(t, { pads: [actuatorPad()] })
  startRumble(60_000)
  startRumble(100)
  t.mock.timers.tick(60_000)
  assert.deepEqual(taken().filter((call) => call[1] !== 'reset').map((call) => call[2]), [5000, 100])
})

test('switching vibration off stops the running one', (t) => {
  const { taken } = page(t, { pads: [actuatorPad()] })
  startRumble(60_000)
  taken()
  writeRumble({ enabled: false })
  assert.deepEqual(taken(), [['pad', 'reset']])
})

test('leaving or hiding the page stops the vibration', (t) => {
  const { win, taken } = page(t, { pads: [actuatorPad()] })
  installRumble(win)
  win.__XIAOCHAO_RUMBLE__.start(60_000, 1)
  taken()
  win.dispatchEvent({ type: 'pagehide' })
  assert.deepEqual(taken(), [['pad', 'reset']])
  win.__XIAOCHAO_RUMBLE__.start(60_000)
  taken()
  win.document.hidden = true
  win.document.dispatchEvent({ type: 'visibilitychange' })
  assert.deepEqual(taken(), [['pad', 'reset']])
  win.document.hidden = false
  win.__XIAOCHAO_RUMBLE__.start(60_000)
  taken()
  win.dispatchEvent({ type: 'xiaochao:hostactive', detail: true })
  assert.deepEqual(taken(), [])
  win.dispatchEvent({ type: 'xiaochao:hostactive', detail: false })
  assert.deepEqual(taken(), [['pad', 'reset']])
})

test('a gamepad that refuses, rejects or throws is no error', async (t) => {
  const rejections = []
  const onRejection = (reason) => rejections.push(reason)
  process.on('unhandledRejection', onRejection)
  t.after(() => process.off('unhandledRejection', onRejection))
  page(t, { pads: [actuatorPad('rejects', () => Promise.reject(new Error('no'))), actuatorPad('throws', () => { throw new Error('no') })] })
  startRumble(300)
  stopRumble()
  await settle()
  assert.deepEqual(rejections, [])
})

test('key pulses are off until chosen, short, only on a gamepad, and never cut a game\'s vibration', (t) => {
  const pads = [actuatorPad()]
  const { win, taken } = page(t, { pads })
  installRumble(win)
  win.__XIAOCHAO_RUMBLE__.key()
  assert.deepEqual(taken(), [])
  writeRumble({ keys: true })
  win.__XIAOCHAO_RUMBLE__.key()
  const [pulse, ...more] = taken()
  assert.ok(pulse[2] > 0 && pulse[2] <= 40)
  assert.deepEqual(more, [])
  startRumble(1000)
  taken()
  win.__XIAOCHAO_RUMBLE__.key()
  assert.deepEqual(taken(), [])
  stopRumble()
  taken()
  pads.length = 0
  win.__XIAOCHAO_RUMBLE__.key()
  assert.deepEqual(taken(), [])
})

test('the choice is saved, announced, and a broken or foreign value is ignored', (t) => {
  const { win } = page(t)
  assert.deepEqual(readRumble(), { enabled: true, strength: 0.7, keys: false, phone: true })
  const heard = []
  win.addEventListener(RUMBLE_EVENT, (event) => heard.push(event.detail))
  assert.deepEqual(writeRumble({ strength: 1, keys: true }), { enabled: true, strength: 1, keys: true, phone: true })
  assert.deepEqual(heard, [readRumble()])
  writeRumble({ strength: 12, phone: 'no' })
  assert.deepEqual(readRumble(), { enabled: true, strength: 0.7, keys: true, phone: true })
  localStorage.setItem('xiaochao.rumble.v1', '{broken')
  assert.equal(readRumble().enabled, true)
})

test('rumbleSupport names the gamepads and says whether one can rumble', (t) => {
  const pads = []
  page(t, { pads })
  assert.deepEqual(rumbleSupport(), { connected: false, rumble: false, names: [] })
  pads.push(plainPad)
  assert.deepEqual(rumbleSupport(), { connected: true, rumble: false, names: ['plain'] })
  pads.push(actuatorPad('pad'))
  assert.deepEqual(rumbleSupport(), { connected: true, rumble: true, names: ['plain', 'pad'] })
})

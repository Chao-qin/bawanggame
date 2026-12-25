import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('./input-mapping.js', import.meta.url), 'utf8')

function createTarget() {
  const listeners = new Map()
  return {
    addEventListener(type, callback) {
      const entries = listeners.get(type) || []
      entries.push(callback)
      listeners.set(type, entries)
    },
    removeEventListener(type, callback) {
      listeners.set(type, (listeners.get(type) || []).filter((entry) => entry !== callback))
    },
    dispatch(type, event = {}) {
      for (const callback of [...(listeners.get(type) || [])]) callback(event)
    },
  }
}

function createEnvironment() {
  const window = createTarget()
  const document = createTarget()
  document.hidden = false
  const values = new Map()
  window.document = document
  window.navigator = { getGamepads: () => [] }
  window.localStorage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
  }
  window.CustomEvent = class CustomEvent {
    constructor(type, init) { this.type = type; this.detail = init?.detail }
  }
  window.dispatchEvent = (event) => window.dispatch(event.type, event)
  window.setTimeout = setTimeout
  window.clearTimeout = clearTimeout
  window.setInterval = () => 1
  window.clearInterval = () => {}
  vm.runInNewContext(source, { window })
  return { window, document }
}

function keyEvent(code, key = code) {
  return {
    code,
    key,
    target: { closest: () => null },
    preventDefault() { this.prevented = true },
    stopImmediatePropagation() { this.stopped = true },
  }
}

test('forwarded physical keys use the active mapping and release on blur', () => {
  const { window } = createEnvironment()
  const edges = []
  const input = window.InputMapping.create({ family: 'flash', gameId: 'html5-forwarded', keyboard: true, trustedOnly: true, repeat: false,
    sink: { press: (action) => edges.push(`P:${action}`), release: (action) => edges.push(`R:${action}`) } })
  input.setTriggers({ ArrowUp: [['KeyQ']] })
  input.physicalKey({ code: 'KeyQ', key: 'q' }, true)
  input.physicalKey({ code: 'KeyQ', key: 'q' }, false)
  input.physicalKey({ code: 'KeyQ', key: 'q' }, true)
  input.releasePhysicalKeys()
  assert.deepEqual(edges, ['P:ArrowUp', 'R:ArrowUp', 'P:ArrowUp', 'R:ArrowUp'])
  input.destroy()
})

test('holds a logical action until both touch and keyboard sources release it', () => {
  const { window, document } = createEnvironment()
  const edges = []
  const input = window.InputMapping.create({
    gameId: 'shared-hold',
    keyboard: true,
    repeat: false,
    sink: { press: (action) => edges.push(`P:${action}`), release: (action) => edges.push(`R:${action}`) },
  })

  input.press('touch:up', 'up')
  const down = keyEvent('ArrowUp')
  document.dispatch('keydown', down)
  document.dispatch('keydown', keyEvent('ArrowUp'))
  document.dispatch('keyup', keyEvent('ArrowUp'))
  assert.deepEqual(edges, ['P:up'])
  input.release('touch:up', 'up')
  assert.deepEqual(edges, ['P:up', 'R:up'])
  assert.equal(down.prevented, true)
  assert.equal(down.stopped, true)
  input.destroy()
})

test('maps gamepad button edges and releases held actions when the controller disconnects', () => {
  const { window } = createEnvironment()
  const edges = []
  const buttons = [{ pressed: true }]
  let pads = [{ index: 0, buttons, axes: [] }]
  window.navigator.getGamepads = () => pads
  const input = window.InputMapping.create({
    gameId: 'gamepad-edge',
    gamepad: true,
    repeat: false,
    sink: { press: (action) => edges.push(`P:${action}`), release: (action) => edges.push(`R:${action}`) },
  })

  input.pollGamepads()
  input.pollGamepads()
  assert.deepEqual(edges, ['P:ok'])
  window.dispatch('gamepaddisconnected', { gamepad: { index: 0 } })
  assert.deepEqual(edges, ['P:ok', 'R:ok'])
  pads = []
  input.pollGamepads()
  input.destroy()
})

test('uses axis hysteresis to avoid repeated direction edges around the threshold', () => {
  const { window } = createEnvironment()
  const edges = []
  const pad = { index: 0, buttons: [], axes: [-0.6, 0] }
  window.navigator.getGamepads = () => [pad]
  const input = window.InputMapping.create({
    gameId: 'axis-hysteresis',
    gamepad: true,
    repeat: false,
    sink: { press: (action) => edges.push(`P:${action}`), release: (action) => edges.push(`R:${action}`) },
  })

  input.pollGamepads()
  pad.axes[0] = -0.45
  input.pollGamepads()
  assert.deepEqual(edges, ['P:left'])
  pad.axes[0] = -0.34
  input.pollGamepads()
  assert.deepEqual(edges, ['P:left', 'R:left'])
  input.destroy()
})

test('keeps legacy delete-key and literal digit defaults', () => {
  const { window, document } = createEnvironment()
  const edges = []
  const input = window.InputMapping.create({
    gameId: 'legacy-key-aliases', keyboard: true, repeat: false,
    sink: { press: (action) => edges.push(`P:${action}`), release: (action) => edges.push(`R:${action}`) },
  })
  document.dispatch('keydown', keyEvent('Delete', 'Delete'))
  document.dispatch('keyup', keyEvent('Delete', 'Delete'))
  document.dispatch('keydown', keyEvent('', '7'))
  document.dispatch('keyup', keyEvent('', '7'))
  assert.deepEqual(edges, ['P:clear', 'R:clear', 'P:num7', 'R:num7'])
  input.destroy()
})

test('polls gamepads only while one is connected', () => {
  const { window } = createEnvironment()
  const timers = new Set()
  let next = 1
  window.setInterval = () => { const id = next++; timers.add(id); return id }
  window.clearInterval = (id) => timers.delete(id)
  let pads = [null, null]
  window.navigator.getGamepads = () => pads
  const input = window.InputMapping.create({ gameId: 'gamepad-idle', gamepad: true, repeat: false, sink: {} })
  assert.equal(timers.size, 0, 'no controller, no polling')
  pads = [{ index: 0, buttons: [], axes: [] }]
  window.dispatch('gamepadconnected', { gamepad: pads[0] })
  assert.equal(timers.size, 1, 'a connected controller is polled')
  window.dispatch('gamepadconnected', { gamepad: pads[0] })
  assert.equal(timers.size, 1, 'and only by one timer')
  pads = [null]
  window.dispatch('gamepaddisconnected', { gamepad: { index: 0 } })
  assert.equal(timers.size, 0, 'polling stops with the last controller')
  input.destroy()
})

test('the flash family presses any key of a keyboard and leaves unbound keys to the game', () => {
  const { window, document } = createEnvironment()
  const edges = []
  const input = window.InputMapping.create({
    family: 'flash',
    gameId: 'flash:game.swf',
    keyboard: true,
    gamepad: true,
    trustedOnly: true,
    repeat: false,
    sink: { press: (action) => edges.push(`P:${action}`), release: (action) => edges.push(`R:${action}`) },
  })
  const arrow = { ...keyEvent('ArrowUp'), isTrusted: true }
  document.dispatch('keydown', arrow)
  assert.equal(arrow.prevented, undefined, 'an unbound key reaches the Flash game untouched')

  input.setTriggers({ Numpad0: [['KeyJ'], ['button:0']], up: [['KeyK']], 'Key A': [['KeyL']] })
  assert.deepEqual(Object.keys(input.triggers()), ['Numpad0'], 'an action is the code of a key')
  document.dispatch('keydown', { ...keyEvent('KeyJ', 'j'), isTrusted: false })
  assert.deepEqual(edges, [], 'the player\'s own synthetic key is not input')
  document.dispatch('keydown', { ...keyEvent('KeyJ', 'j'), isTrusted: true })
  document.dispatch('keyup', { ...keyEvent('KeyJ', 'j'), isTrusted: true })
  assert.deepEqual(edges, ['P:Numpad0', 'R:Numpad0'])

  window.navigator.getGamepads = () => [{ index: 0, buttons: [{ pressed: true }], axes: [] }]
  input.pollGamepads()
  assert.deepEqual(edges.splice(0), ['P:Numpad0', 'R:Numpad0', 'P:Numpad0'])
  input.press('t9:1:star', 'star')
  assert.deepEqual(edges, [], 'phone actions do not exist in the flash family')
  input.press('t9:1:a', 'Enter')
  input.press('t9:2:b', 'Enter')
  input.release('t9:1:a', 'Enter')
  assert.deepEqual(edges, ['P:Enter'], 'two fingers hold one key')
  input.release('t9:2:b', 'Enter')
  assert.deepEqual(edges, ['P:Enter', 'R:Enter'])
  input.destroy()
})

test('a Flash screen key is a control by itself, whatever it sends', () => {
  const { window } = createEnvironment()
  window.__XIAOCHAO_INPUT_PROFILE__ = { triggers: { KeyC: [['screen:a', 'screen:b']], ArrowRight: [['screen:up']] } }
  const { input, edges } = record(window, { gameId: 'flash-screen', family: 'flash' })
  const taken = () => edges.splice(0)
  input.press('t9:1', 'ArrowUp', 'arrow-up')
  input.release('t9:1', 'ArrowUp')
  assert.deepEqual(taken(), ['P:ArrowUp', 'R:ArrowUp'], 'another key that sends the same code')
  input.press('t9:1', 'ArrowUp', 'up')
  input.release('t9:1', 'ArrowUp')
  assert.deepEqual(taken(), ['P:ArrowRight', 'R:ArrowRight'])
  input.press('t9:2', 'Enter', 'a')
  input.press('t9:3', 'Enter', 'b')
  assert.deepEqual(taken(), ['P:KeyC'], 'two keys that send one code are still two keys')
  input.release('t9:3', 'Enter')
  input.release('t9:2', 'Enter')
  taken()
  // Alone each presses its own key, and the one it was set to meanwhile.
  for (const code of ['Enter', 'Numpad0']) {
    input.press('t9:4', code, 'a')
    input.release('t9:4', code)
    assert.deepEqual(taken()[0], `P:${code}`)
    input.setTriggers(code === 'Enter' ? { KeyC: [['screen:a', 'screen:b']] } : {})
    taken()
  }
  input.destroy()
})

test('a Flash screen key set to another code while the triggers stay presses the new one', () => {
  const { window } = createEnvironment()
  window.__XIAOCHAO_INPUT_PROFILE__ = { triggers: { KeyC: [['screen:a', 'screen:b']] } }
  const { input, edges } = record(window, { gameId: 'flash-screen-set', family: 'flash' })
  for (const code of ['Space', 'Numpad0']) {
    input.press('t9:1', code, 'a')
    input.release('t9:1', code)
    input.pollGamepads()
  }
  assert.deepEqual(edges.filter((edge) => edge.startsWith('P')), ['P:Space', 'P:Numpad0'])
  input.destroy()
})

test('keys pressed in a layer over the game are not the game\'s', () => {
  const { window, document } = createEnvironment()
  const { input, edges } = record(window, { gameId: 'layers', family: 'phone' })
  for (const layer of ['.runtimeSheet', '.keyPickerPopup', '.keypadMenu', '.keypadActionSheet', '.adm-action-sheet', '.adm-dialog']) {
    const event = { ...keyEvent('Enter'), target: { closest: (selector) => selector.split(', ').includes(layer) } }
    document.dispatch('keydown', event)
    assert.equal(event.prevented, undefined, layer)
  }
  assert.deepEqual(edges, [])
  input.destroy()
})

test('games without their own bindings follow the family\'s global choice', () => {
  const { window, document } = createEnvironment()
  window.localStorage.setItem(window.InputMapping.globalKey('phone'), JSON.stringify({ keyboard: { KeyK: 'ok' }, gamepad: { 'button:7': 'ok' } }))
  const edges = []
  const input = window.InputMapping.create({
    gameId: 'global', keyboard: true, gamepad: true, repeat: false,
    sink: { press: (action) => edges.push(`P:${action}`) },
  })
  assert.deepEqual({ ...input.keyboardBindings() }, { KeyK: 'ok' }, 'a saved global map replaces the defaults')
  assert.deepEqual({ ...input.gamepadBindings() }, { 'button:7': 'ok' })
  document.dispatch('keydown', keyEvent('Enter'))
  document.dispatch('keydown', keyEvent('KeyK', 'k'))
  assert.deepEqual(edges, ['P:ok'])
  input.destroy()

  // The game kept no copy: a later global change reaches it.
  assert.equal(input.legacyBindings(), null)
  window.localStorage.setItem(window.InputMapping.globalKey('phone'), JSON.stringify({ keyboard: { KeyL: 'ok' } }))
  const again = window.InputMapping.create({ gameId: 'global', keyboard: true, repeat: false })
  assert.deepEqual({ ...again.keyboardBindings() }, { KeyL: 'ok' })
  again.destroy()
})

test('the shoulder buttons press the soft keys', () => {
  const { window } = createEnvironment()
  const edges = []
  window.navigator.getGamepads = () => [{ index: 0, buttons: [{}, {}, {}, {}, { pressed: true }, { pressed: true }], axes: [] }]
  const input = window.InputMapping.create({ gameId: 'soft', gamepad: true, repeat: false, sink: { press: (action) => edges.push(action) } })
  input.pollGamepads()
  assert.deepEqual(edges.sort(), ['back', 'choice'])
  input.destroy()
})

test('a game\'s own saved map is complete, and comes before the global one', () => {
  const { window, document } = createEnvironment()
  window.localStorage.setItem(window.InputMapping.globalKey('phone'), JSON.stringify({ keyboard: { KeyK: 'ok', ArrowUp: 'up' }, gamepad: { 'button:12': 'up' } }))
  window.localStorage.setItem('xiaochao.input.v1.own-map', JSON.stringify({ keyboard: { KeyW: 'up' }, gamepad: { 'button:7': 'up' } }))
  const edges = []
  const input = window.InputMapping.create({
    gameId: 'own-map', keyboard: true, gamepad: true, repeat: false,
    sink: { press: (action) => edges.push(`P:${action}`) },
  })
  assert.deepEqual({ ...input.keyboardBindings() }, { KeyW: 'up' }, 'a key the player moved or cleared does not come back')
  assert.deepEqual({ ...input.gamepadBindings() }, { 'button:7': 'up' })
  document.dispatch('keydown', keyEvent('ArrowUp'))
  document.dispatch('keydown', keyEvent('KeyK', 'k'))
  assert.deepEqual(edges, [])
  document.dispatch('keydown', keyEvent('KeyW', 'w'))
  assert.deepEqual(edges, ['P:up'])
  input.destroy()

  // A map of one device says nothing about the other.
  window.localStorage.setItem('xiaochao.input.v1.own-map', JSON.stringify({ keyboard: { KeyW: 'up' } }))
  const again = window.InputMapping.create({ gameId: 'own-map', keyboard: true, gamepad: true, repeat: false })
  assert.deepEqual({ ...again.gamepadBindings() }, { 'button:12': 'up' })
  assert.deepEqual(plain(again.legacyBindings()), { keyboard: { KeyW: 'up' } })
  again.destroy()
})

test('a legacy J2ME keymap becomes the game\'s own bindings once, and stays gone once they are dropped', () => {
  const { window } = createEnvironment()
  window.localStorage.removeItem = (key) => window.localStorage.setItem(key, '')
  let keymap = { up: 'KeyW' }
  let migrated = 0
  // The runtime drops its copy when told to.
  const launch = () => window.InputMapping.create({
    gameId: 'legacy', keyboard: true, repeat: false,
    legacyKeyboardMap: keymap, onLegacyKeymapMigrated: () => { migrated++; keymap = {} },
  })
  const input = launch()
  assert.equal(input.keyboardBindings().KeyW, 'up')
  assert.deepEqual(plain(input.legacyBindings()), { keyboard: plain(input.keyboardBindings()) }, 'a complete map')
  assert.equal(migrated, 1, 'the runtime is told to drop its old copy')
  input.destroy()

  const saved = launch()
  assert.equal(saved.legacyBindings().keyboard.KeyW, 'up', 'the migrated map is saved for the game')
  saved.dropLegacyBindings()
  saved.destroy()

  const again = launch()
  assert.equal(again.legacyBindings(), null)
  assert.equal(again.keyboardBindings().KeyW, undefined)
  assert.equal(again.keyboardBindings().ArrowUp, 'up')
  assert.equal(migrated, 1)
  again.destroy()
})

test('a legacy J2ME keymap does not replace the bindings the game already has', () => {
  const { window } = createEnvironment()
  window.localStorage.setItem('xiaochao.input.v1.legacy-own', JSON.stringify({ keyboard: { KeyK: 'up' } }))
  const input = window.InputMapping.create({ gameId: 'legacy-own', keyboard: true, repeat: false, legacyKeyboardMap: { up: 'KeyW' } })
  assert.deepEqual({ ...input.keyboardBindings() }, { KeyK: 'up' })
  input.destroy()
})

test('a legacy keymap on a digit key moves both of its spellings', () => {
  for (const spelling of ['Digit5', '5']) {
    const { window, document } = createEnvironment()
    const edges = []
    const input = window.InputMapping.create({
      gameId: 'legacy-digit', keyboard: true, repeat: false, legacyKeyboardMap: { up: spelling },
      sink: { press: (action) => edges.push(action) },
    })
    document.dispatch('keydown', keyEvent('Digit5', '5'))
    assert.deepEqual(edges, ['up'])
    const bindings = input.keyboardBindings()
    assert.deepEqual([bindings.Digit5, bindings['5']].filter(Boolean), ['up'])
    assert.equal(bindings.Numpad5, 'num5', 'the numeric keypad is another key')
    input.destroy()
  }
})

// ---- Triggers and chords ----

/** A game whose triggers are `triggers`, on a clock the test advances. */
function startGame({ triggers, options = {}, pads = [] } = {}) {
  const { window, document } = createEnvironment()
  let time = 0
  let nextTimer = 1
  const timers = new Map()
  window.setTimeout = (run, ms) => { timers.set(nextTimer, { run, at: time + ms }); return nextTimer++ }
  window.clearTimeout = (id) => timers.delete(id)
  const advance = (ms) => {
    const end = time + ms
    for (;;) {
      const due = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      timers.delete(due[0])
      time = due[1].at
      due[1].run()
    }
    time = end
  }
  if (triggers) window.__XIAOCHAO_INPUT_PROFILE__ = { triggers }
  const device = { pads }
  window.navigator.getGamepads = () => device.pads
  const edges = []
  const input = window.InputMapping.create({
    gameId: 'chords', keyboard: true, gamepad: true, repeat: false, ...options,
    sink: { press: (action) => edges.push(`P:${action}`), release: (action) => edges.push(`R:${action}`), repeat: (action) => edges.push(`+:${action}`) },
  })
  const key = (type) => (code, key = code) => {
    const event = keyEvent(code, key)
    document.dispatch(type, event)
    return event
  }
  // The edges since the last call.
  const taken = () => edges.splice(0)
  return { window, document, input, edges, taken, advance, timers, device, down: key('keydown'), up: key('keyup') }
}

const plain = (value) => JSON.parse(JSON.stringify(value))
const padWith = (...pressed) => ({ index: 0, axes: [0, 0], buttons: Array.from({ length: 16 }, (_, index) => ({ pressed: pressed.includes(index) })) })
const AB = { ok: [['KeyA', 'KeyB']], up: [['KeyA']], down: [['KeyB']], left: [['KeyC']] }

test('a chord fires when its last control goes down, and only the chord', () => {
  const { down, up, taken, advance } = startGame({ triggers: AB })
  down('KeyA')
  advance(40)
  down('KeyB')
  assert.deepEqual(taken(), ['P:ok'])
  advance(500)
  up('KeyA')
  assert.deepEqual(taken(), ['R:ok'])
  up('KeyB')
  advance(500)
  assert.deepEqual(taken(), [])
})

test('a complete chord suppresses the chords and single controls it contains', () => {
  const { down, up, taken, advance } = startGame({ triggers: { ...AB, right: [['KeyA', 'KeyB', 'KeyC']] } })
  down('KeyA')
  advance(100)
  assert.deepEqual(taken(), ['P:up'])
  down('KeyB')
  assert.deepEqual(taken(), ['R:up', 'P:ok'])
  down('KeyC')
  assert.deepEqual(taken(), ['R:ok', 'P:right'])
  up('KeyC')
  assert.deepEqual(taken(), ['R:right'])
})

test('letting go of a chord piece by piece does not fire the chords it contains', () => {
  const { down, up, taken, advance } = startGame({ triggers: { right: [['KeyA', 'KeyB', 'KeyC']], ok: [['KeyA', 'KeyB']], num1: [['KeyB', 'KeyC']], up: [['KeyA']], left: [['KeyD']] } })
  down('KeyA')
  down('KeyB')
  down('KeyC')
  assert.deepEqual(taken(), ['P:ok', 'R:ok', 'P:right'])
  up('KeyC')
  advance(500)
  assert.deepEqual(taken(), ['R:right'], 'A+B stays blocked')
  down('KeyD')
  assert.deepEqual(taken(), ['P:left'], 'whatever else is pressed')
  down('KeyC')
  assert.deepEqual(taken(), ['P:right'], 'the whole chord can fire again')
  up('KeyC')
  taken()
  up('KeyB')
  down('KeyB')
  assert.deepEqual(taken(), ['P:ok'], 'pressing one of its own controls again makes A+B count')
  up('KeyB')
  down('KeyB')
  assert.deepEqual(taken(), ['R:ok', 'P:ok'], 'each time')
  up('KeyB')
  taken()
  down('KeyC')
  down('KeyB')
  assert.deepEqual(taken(), ['P:right'])
  up('KeyA')
  advance(500)
  assert.deepEqual(taken(), ['R:right'], 'B+C was never pressed by itself')
})

test('a control that is part of a chord fires its own trigger after the wait', () => {
  const { down, up, taken, advance } = startGame({ triggers: AB })
  down('KeyA')
  advance(59)
  assert.deepEqual(taken(), [])
  advance(1)
  assert.deepEqual(taken(), ['P:up'])
  up('KeyA')
  assert.deepEqual(taken(), ['R:up'])
  down('KeyA')
  assert.deepEqual(taken(), [], 'every press waits anew')
})

test('released before the wait is over, it still counts as a tap the game can see', () => {
  const { down, up, taken, advance } = startGame({ triggers: AB })
  down('KeyA')
  advance(20)
  up('KeyA')
  assert.deepEqual(taken(), ['P:up'])
  advance(33)
  assert.deepEqual(taken(), [])
  advance(1)
  assert.deepEqual(taken(), ['R:up'])
  down('KeyA')
  up('KeyA')
  advance(10)
  down('KeyA')
  up('KeyA')
  advance(100)
  assert.deepEqual(taken(), ['P:up', 'R:up', 'P:up', 'R:up'], 'two quick taps stay two presses')
})

test('a control a chord used does not fire its own trigger until it is pressed again', () => {
  const { down, up, taken, advance } = startGame({ triggers: AB })
  down('KeyA')
  down('KeyB')
  up('KeyB')
  assert.deepEqual(taken(), ['P:ok', 'R:ok'])
  advance(500)
  assert.deepEqual(taken(), [])
  up('KeyA')
  advance(500)
  assert.deepEqual(taken(), [], 'and its release is no tap either')
  down('KeyA')
  advance(60)
  assert.deepEqual(taken(), ['P:up'])
})

test('pressing one control again while the other stays down fires the chord each time', () => {
  const { down, up, taken } = startGame({ triggers: AB })
  down('KeyA')
  for (let i = 0; i < 3; i += 1) {
    down('KeyB')
    up('KeyB')
  }
  assert.deepEqual(taken(), ['P:ok', 'R:ok', 'P:ok', 'R:ok', 'P:ok', 'R:ok'])
})

test('controls outside every chord fire synchronously', () => {
  const { down, up, taken, timers } = startGame({ triggers: AB })
  down('KeyC')
  assert.deepEqual(taken(), ['P:left'])
  up('KeyC')
  assert.deepEqual(taken(), ['R:left'])
  assert.equal(timers.size, 0)
})

test('a chord can mix devices, and a held chord repeats its action', () => {
  const { down, input, taken, advance, device } = startGame({ triggers: { ok: [['KeyA', 'button:0']] }, options: { repeat: true, repeatDelay: 450, repeatInterval: 100 } })
  const modifier = down('KeyA')
  assert.equal(modifier.prevented, true, 'a key that is only part of a chord is bound')
  assert.equal(down('KeyZ').prevented, undefined)
  device.pads = [padWith(0)]
  input.pollGamepads()
  advance(550)
  assert.deepEqual(taken(), ['P:ok', '+:ok', '+:ok'])
})

test('two gamepads can hold one action together', () => {
  const { input, taken, device } = startGame()
  device.pads = [padWith(0), padWith(0)]
  input.pollGamepads()
  device.pads = [padWith(), padWith(0)]
  input.pollGamepads()
  assert.deepEqual(taken(), ['P:ok'])
  device.pads = [padWith(), padWith()]
  input.pollGamepads()
  assert.deepEqual(taken(), ['R:ok'])
})

test('a game in a frame reads the gamepads its parent window sees', () => {
  const { window, input, taken } = startGame()
  window.parent = { navigator: { getGamepads: () => [padWith(0)] } }
  window.parent.parent = window.parent
  input.pollGamepads()
  assert.deepEqual(taken(), ['P:ok'])
  const foreign = {}
  Object.defineProperty(foreign, 'navigator', { get() { throw new Error('cross-origin') } })
  window.parent = foreign
  input.pollGamepads()
  assert.deepEqual(taken(), ['R:ok'])
})

test('one key press is one control, whichever of its names the table uses', () => {
  const { down, up, taken } = startGame({ triggers: { num5: [['5']], ok: [['Digit5']], num8: [['Digit8']], up: [['Numpad1']], num1: [['1']] } })
  down('Digit5', '5')
  up('Digit5', '5')
  down('Numpad1', '1')
  up('Numpad1', '1')
  assert.deepEqual(taken(), ['P:ok', 'R:ok', 'P:up', 'R:up'])
  down('Digit8', '*')
  up('Digit8', '8')
  assert.deepEqual(taken(), ['P:star', 'R:star'], 'Shift+8 is the star key')
})

test('Shift and a digit can be a chord, in either order', () => {
  const { down, up, taken } = startGame({ triggers: { ok: [['ShiftLeft', 'Digit8']], num8: [['Digit8']] } })
  down('ShiftLeft', 'Shift')
  down('Digit8', '*')
  assert.deepEqual(taken(), ['P:ok'])
  up('Digit8', '*')
  up('ShiftLeft', 'Shift')
  taken()
  down('Digit8', '8')
  down('ShiftLeft', 'Shift')
  assert.deepEqual(taken(), ['P:ok'])
})

test('screen keys press their action directly while no trigger uses one', () => {
  const { input, taken, timers } = startGame({ triggers: AB })
  input.press('t9:1:up', 'up')
  input.press('touch:ok', 'ok')
  input.repeat('touch:ok', 'ok')
  assert.deepEqual(taken(), ['P:up', 'P:ok', '+:ok'])
  assert.equal(timers.size, 0)
  input.release('t9:1:up', 'up')
  input.release('touch:ok', 'ok')
  assert.deepEqual(taken(), ['R:up', 'R:ok'])
})

test('screen keys are controls once a trigger uses one: rebound, combined, and the rest keep their action', () => {
  const { input, taken, advance } = startGame({ triggers: { ok: [['screen:up']], num0: [['screen:star', 'screen:pound']] } })
  input.press('touch:up', 'up')
  input.press('t9:1:left', 'left')
  assert.deepEqual(taken(), ['P:ok', 'P:left'], 'up is rebound, left keeps its own action, both at once')
  input.repeat('touch:up', 'up')
  assert.deepEqual(taken(), [], 'the trigger repeats its own action; the keypad\'s repeat of the old one is dropped')
  input.release('touch:up', 'up')
  input.release('t9:1:left', 'left')
  assert.deepEqual(taken(), ['R:ok', 'R:left'])
  input.press('t9:1:star', 'star')
  input.press('t9:2:pound', 'pound')
  assert.deepEqual(taken(), ['P:num0'])
  input.release('t9:1:star', 'star')
  input.release('t9:2:pound', 'pound')
  taken()
  input.press('t9:1:star', 'star')
  advance(60)
  assert.deepEqual(taken(), ['P:star'])
})

for (const [name, cut] of Object.entries({
  'changing the triggers': ({ input }) => input.setTriggers(AB),
  'losing focus': ({ window }) => window.dispatch('blur'),
  'hiding the page': ({ document }) => { document.hidden = true; document.dispatch('visibilitychange') },
  'leaving the page': ({ window }) => window.dispatch('pagehide'),
  'a gamepad going away': ({ window }) => window.dispatch('gamepaddisconnected', { gamepad: { index: 0 } }),
  'destroying the controller': ({ input }) => input.destroy(),
})) {
  test(`${name} releases every action and drops every timer`, () => {
    const game = startGame({ triggers: { ...AB, num1: [['KeyD', 'KeyE']], num2: [['KeyD']], num3: [['KeyE']] }, options: { repeat: true } })
    const { down, up, taken, timers, advance, input } = game
    down('KeyC') // held
    down('KeyA')
    up('KeyA') // a tap still running
    down('KeyD') // waiting for its chord
    input.press('touch:ret', 'ret')
    assert.deepEqual(taken(), ['P:left', 'P:up', 'P:ret'])
    cut(game)
    assert.deepEqual(taken().sort(), ['R:left', 'R:ret', 'R:up'])
    assert.equal(timers.size, 0)
    advance(1000)
    assert.deepEqual(taken(), [])
  })
}

test('what is held while the triggers change must be released before it counts', () => {
  const { down, up, input, taken, device } = startGame({ triggers: AB })
  down('KeyC')
  device.pads = [padWith(0)]
  input.pollGamepads()
  input.press('touch:ok', 'ok')
  taken()
  input.setTriggers({ right: [['KeyC']], num1: [['button:0']], num2: [['screen:ok']] })
  taken()
  down('KeyC')
  input.pollGamepads()
  input.repeat('touch:ok', 'ok')
  up('KeyC')
  input.release('touch:ok', 'ok')
  device.pads = [padWith()]
  input.pollGamepads()
  assert.deepEqual(taken(), [])
  down('KeyC')
  device.pads = [padWith(0)]
  input.pollGamepads()
  input.press('touch:ok', 'ok')
  assert.deepEqual(taken(), ['P:right', 'P:num1', 'P:num2'])
})

test('a capture collects what is pressed, reports it once everything is up, and leaks nothing to the game', () => {
  const { down, up, input, taken, device, advance, window } = startGame()
  device.pads = [padWith(3)]
  input.pollGamepads()
  down('ArrowUp')
  taken()
  const changes = []
  const done = []
  device.pads = [padWith(3, 5)] // pressed since the last poll, still before the capture
  input.captureChord((controls) => done.push(plain(controls)), (controls) => changes.push(plain(controls)))
  assert.deepEqual(taken().sort(), ['R:clear', 'R:up'], 'what was held is let go')
  input.pollGamepads()
  down('ArrowUp')
  up('ArrowUp')
  device.pads = [padWith()]
  input.pollGamepads()
  assert.deepEqual(changes, [], 'controls held before the capture do not count')

  const escape = { ...keyEvent('Escape'), target: { closest: () => ({}) } }
  window.document.dispatch('keydown', escape)
  assert.equal(escape.prevented, true, 'any key is captured, wherever the focus is')
  input.press('t9:1:ok', 'ok')
  device.pads = [padWith(6)]
  input.pollGamepads()
  down('KeyX')
  assert.deepEqual(changes, [['Escape'], ['Escape', 'screen:ok'], ['Escape', 'screen:ok', 'button:6']], 'a chord has three controls at most')
  up('Escape')
  input.release('t9:1:ok', 'ok')
  device.pads = [padWith()]
  input.pollGamepads()
  assert.deepEqual(done, [])
  up('KeyX')
  assert.deepEqual(done, [['Escape', 'screen:ok', 'button:6']])
  advance(1000)
  assert.deepEqual(taken(), [])
  down('ArrowUp')
  assert.deepEqual(taken(), ['P:up'], 'and the game gets input again')
})

test('a cancelled capture leaks nothing either: what is still held does not press', () => {
  const { down, up, input, taken, device } = startGame()
  const done = []
  input.captureChord((controls) => done.push(controls))
  down('ArrowUp')
  device.pads = [padWith(0)]
  input.pollGamepads()
  input.press('touch:left', 'left')
  input.cancelCapture()
  down('ArrowUp')
  input.pollGamepads()
  up('ArrowUp')
  input.release('touch:left', 'left')
  assert.deepEqual(taken(), [])
  assert.deepEqual(done, [])
  down('ArrowUp')
  assert.deepEqual(taken(), ['P:up'])
})

test('a key repeating from before the capture is not captured', () => {
  const { document, input, down, up } = startGame({ triggers: {} })
  const done = []
  input.captureChord((controls) => done.push(plain(controls)))
  document.dispatch('keydown', { ...keyEvent('KeyQ'), repeat: true })
  down('KeyW')
  up('KeyW')
  assert.deepEqual(done, [['KeyW']])
})

test('a captured star key works once it is bound', () => {
  const { input, down, up, taken } = startGame({ triggers: {} })
  let captured
  input.captureChord((controls) => { captured = plain(controls) })
  down('NumpadMultiply', '*')
  up('NumpadMultiply', '*')
  input.setTriggers({ ok: [captured] })
  down('NumpadMultiply', '*')
  assert.deepEqual(taken(), ['P:ok'])
})

test('a trigger that uses a gamepad asks for its key pulse; other presses do not', () => {
  const { window, input, down, device, taken } = startGame()
  let pulses = 0
  window.__XIAOCHAO_RUMBLE__ = { key: () => { pulses += 1 } }
  down('ArrowUp')
  input.press('touch:left', 'left')
  assert.equal(pulses, 0)
  device.pads = [padWith(0)]
  input.pollGamepads()
  input.pollGamepads()
  assert.equal(pulses, 1)
  taken()
})

test('the scheme chosen by the page comes before the game\'s and the global single-key bindings', () => {
  const { window } = createEnvironment()
  window.localStorage.setItem('xiaochao.input.v1.game', JSON.stringify({ keyboard: { KeyK: 'ok' } }))
  window.localStorage.setItem(window.InputMapping.globalKey('phone'), JSON.stringify({ gamepad: { 'button:7': 'up' } }))
  const legacy = window.InputMapping.create({ gameId: 'game', keyboard: true })
  assert.deepEqual(plain(legacy.triggers()), { up: [['button:7']], ok: [['KeyK']] })
  legacy.destroy()
  window.__XIAOCHAO_INPUT_PROFILE__ = { triggers: { down: [['KeyS', 'KeyD', 'KeyS']], jump: [['KeyJ']], left: [[], ['a', 'b', 'c', 'd'], ['x'], ['x']] } }
  const input = window.InputMapping.create({ gameId: 'game', keyboard: true })
  assert.deepEqual(plain(input.triggers()), { down: [['KeyD', 'KeyS']], left: [['x']] })
  const copy = input.triggers()
  copy.left[0].push('y')
  assert.deepEqual(plain(input.triggers().left), [['x']], 'triggers() is a copy')
  input.destroy()
})

test('the default triggers say the same as the default bindings', () => {
  const { window } = createEnvironment()
  const { triggers, keyboard, gamepad } = window.InputMapping.family('phone').defaults
  const flat = {}
  for (const [action, chords] of Object.entries(triggers)) for (const chord of chords) flat[chord.join()] = action
  assert.deepEqual(flat, plain({ ...keyboard, ...gamepad }))
  assert.deepEqual(plain(window.InputMapping.normalizeTriggers('phone', triggers)), plain(triggers))
})

test('a game\'s older own bindings can be read and dropped, whatever scheme is in use', () => {
  const { window } = createEnvironment()
  window.localStorage.removeItem = (key) => window.localStorage.setItem(key, '')
  window.localStorage.setItem('xiaochao.input.v1.old', JSON.stringify({ keyboard: { KeyK: 'ok' } }))
  window.__XIAOCHAO_INPUT_PROFILE__ = { triggers: AB }
  const input = window.InputMapping.create({ gameId: 'old', keyboard: true })
  assert.deepEqual(plain(input.legacyBindings()), { keyboard: { KeyK: 'ok' } })
  input.setTriggers({ ok: [['KeyZ']] })
  assert.deepEqual(plain(input.legacyBindings()), { keyboard: { KeyK: 'ok' } }, 'changing triggers saves nothing')
  input.dropLegacyBindings()
  assert.equal(input.legacyBindings(), null)
  assert.deepEqual(plain(input.triggers()), { ok: [['KeyZ']] })
  input.destroy()
  delete window.__XIAOCHAO_INPUT_PROFILE__
  const again = window.InputMapping.create({ gameId: 'old', keyboard: true, legacyKeyboardMap: { up: 'KeyW' } })
  assert.equal(again.legacyBindings().keyboard.KeyW, 'up', 'an older J2ME keymap becomes the game\'s own bindings')
  assert.equal(again.legacyBindings().keyboard.KeyK, undefined)
  again.destroy()
})

test('the page hears of a controller after its runtime published or dropped it', async () => {
  const { window } = createEnvironment()
  const seen = []
  window.addEventListener('xiaochao:inputcontroller', () => seen.push(Boolean(window.controller)))
  window.controller = window.InputMapping.create({ gameId: 'announce' })
  await Promise.resolve().then(() => {})
  assert.deepEqual(seen, [true])
  window.controller.destroy()
  delete window.controller
  await Promise.resolve().then(() => {})
  assert.deepEqual(seen, [true, false])
})

function record(window, options) {
  const edges = []
  const input = window.InputMapping.create({
    keyboard: true, repeat: false, ...options,
    sink: { press: (action) => edges.push(`P:${action}`), release: (action) => edges.push(`R:${action}`) },
  })
  return { input, edges }
}

test('a Flash key that only belongs to chords still reaches the game; the press completing a chord does not', () => {
  const { window, document } = createEnvironment()
  window.__XIAOCHAO_INPUT_PROFILE__ = { triggers: { KeyC: [['ArrowLeft', 'KeyX']], Numpad1: [['KeyZ']] } }
  const { input, edges } = record(window, { gameId: 'flash-chord', family: 'flash' })
  const send = (type, code) => { const event = keyEvent(code); document.dispatch(type, event); return Boolean(event.prevented) }
  assert.deepEqual([send('keydown', 'ArrowLeft'), send('keydown', 'ArrowLeft'), send('keyup', 'ArrowLeft')], [false, false, false])
  assert.deepEqual(edges, [])
  assert.deepEqual([send('keydown', 'ArrowLeft'), send('keydown', 'KeyX')], [false, true])
  assert.deepEqual(edges, ['P:KeyC'])
  assert.deepEqual([send('keyup', 'KeyX'), send('keyup', 'ArrowLeft')], [true, false])
  assert.deepEqual(edges, ['P:KeyC', 'R:KeyC'])
  assert.equal(send('keydown', 'KeyZ'), true, 'a key with its own action is taken over')
  input.destroy()
})

test('Shift+8 stays the star key unless a chord has the key together with Shift', () => {
  for (const [chord, expected] of [[['Digit8', 'KeyA'], 'P:star'], [['Digit8', 'ShiftLeft'], 'P:ok']]) {
    const { window, document } = createEnvironment()
    window.__XIAOCHAO_INPUT_PROFILE__ = { triggers: { num8: [['Digit8']], ok: [chord] } }
    const { input, edges } = record(window, { gameId: 'shift-8' })
    document.dispatch('keydown', keyEvent('ShiftLeft', 'Shift'))
    document.dispatch('keydown', keyEvent('Digit8', '*'))
    assert.deepEqual(edges, [expected])
    input.destroy()
  }
})

test('a key bound by character and in a chord by code is one key: alone it presses its own action', async () => {
  const { window, document } = createEnvironment()
  window.__XIAOCHAO_INPUT_PROFILE__ = { triggers: { num5: [['5']], left: [['z']], ok: [['Digit5', 'KeyA'], ['KeyZ', 'KeyA']] } }
  const { input, edges } = record(window, { gameId: 'spelling' })
  for (const [code, key] of [['Digit5', '5'], ['KeyZ', 'z']]) {
    document.dispatch('keydown', keyEvent(code, key))
    await new Promise((resolve) => setTimeout(resolve, 80))
    document.dispatch('keyup', keyEvent(code, key))
  }
  assert.deepEqual(edges, ['P:num5', 'R:num5', 'P:left', 'R:left'])
  document.dispatch('keydown', keyEvent('Digit5', '5'))
  document.dispatch('keydown', keyEvent('KeyA', 'a'))
  assert.deepEqual(edges.slice(4), ['P:ok'])
  input.destroy()
})

test('a chord recorded with * or # in any place fires when it is played', () => {
  for (const presses of [[['KeyQ', 'q'], ['NumpadMultiply', '*']], [['NumpadMultiply', '*'], ['KeyQ', 'q']], [['ShiftLeft', 'Shift'], ['Digit8', '*']]]) {
    const { window, document } = createEnvironment()
    window.__XIAOCHAO_INPUT_PROFILE__ = { triggers: { choice: [['KeyQ']] } }
    const { input, edges } = record(window, { gameId: 'symbols' })
    const type = () => {
      for (const key of presses) document.dispatch('keydown', keyEvent(...key))
      for (const key of presses) document.dispatch('keyup', keyEvent(...key))
    }
    let chord = null
    input.captureChord((controls) => { chord = controls })
    type()
    input.setTriggers({ choice: [['KeyQ']], ok: [chord] })
    type()
    assert.ok(edges.includes('P:ok'), `${JSON.stringify(chord)} gave ${edges}`)
    input.destroy()
  }
})


test('the libretro family accepts console targets and matches the UI defaults', async () => {
  const { LIBRETRO_DEFAULT_TRIGGERS } = await import('../../apps/web/src/keyboard/libretro-input.js')
  const { window, document } = createEnvironment()
  const edges = []
  const input = window.InputMapping.create({
    family: 'libretro', gameId: 'libretro:demo.nes', keyboard: true, gamepad: true, trustedOnly: true, repeat: false,
    sink: { press: (action) => edges.push(`P:${action}`), release: (action) => edges.push(`R:${action}`) },
  })
  document.dispatch('keydown', { ...keyEvent('KeyZ', 'z'), isTrusted: true })
  document.dispatch('keyup', { ...keyEvent('KeyZ', 'z'), isTrusted: true })
  document.dispatch('keydown', { ...keyEvent('KeyM', 'm'), isTrusted: true })
  assert.deepEqual(edges, ['P:KeyZ', 'R:KeyZ'], 'only console targets take effect')
  assert.deepEqual(JSON.parse(JSON.stringify(window.InputMapping.family('libretro').defaults.triggers)), JSON.parse(JSON.stringify(LIBRETRO_DEFAULT_TRIGGERS)))
  input.setTriggers({ KeyZ: [['KeyM']] })
  document.dispatch('keydown', { ...keyEvent('KeyM', 'm'), isTrusted: true })
  document.dispatch('keyup', { ...keyEvent('KeyM', 'm'), isTrusted: true })
  assert.deepEqual(edges.slice(-2), ['P:KeyZ', 'R:KeyZ'], 'physical keys can be remapped to a console button')
  assert.deepEqual(Object.keys(input.triggers()), ['KeyZ'], 'unknown targets are dropped')
  input.destroy()
})

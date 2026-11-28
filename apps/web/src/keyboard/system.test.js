import test from 'node:test'
import assert from 'node:assert/strict'
import { bindControl, controlName, controlsFor, familyForRuntime, globalBindingsKey, heldGamepadControl, previewAction, readGlobalBindings, unbindAction, writeGlobalBindings } from './system.js'

const memoryStorage = () => {
  const values = new Map()
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test('every runtime belongs to one keyboard family', () => {
  assert.equal(familyForRuntime('j2me').id, 'phone')
  assert.equal(familyForRuntime('maopao').id, 'phone')
  assert.equal(familyForRuntime('flash').id, 'flash')
  assert.equal(familyForRuntime('local-revival'), null)
})

test('controls read as key names and gamepad parts', () => {
  assert.deepEqual(['KeyJ', 'Digit3', 'Numpad5', 'ArrowUp', 'button:0', 'axis:1:-', 'F13'].map(controlName),
    ['J', '3', '小键盘 5', '↑', '手柄按钮 1', '摇杆轴 2 负向', 'F13'])
  assert.equal(controlsFor({ KeyJ: 'ok', Enter: 'ok', KeyK: 'up' }, 'ok'), 'J、Enter')
  assert.equal(controlsFor({}, 'ok'), '未绑定')
  assert.equal(controlsFor({ Digit0: 'num0', 0: 'num0', Numpad0: 'num0' }, 'num0'), '0、小键盘 0', 'one name per key')
})

test('binding a control replaces the action\'s previous controls; clearing removes them', () => {
  const bindings = { Enter: 'ok', KeyJ: 'ok', ArrowUp: 'up' }
  assert.deepEqual(bindControl(bindings, 'ok', 'KeyK'), { ArrowUp: 'up', KeyK: 'ok' })
  assert.deepEqual(bindControl(bindings, 'up', 'KeyJ'), { Enter: 'ok', KeyJ: 'up' }, 'a control moves to its new action')
  assert.deepEqual(bindControl({ Digit5: 'num5', 5: 'num5', Numpad5: 'num5' }, 'ok', 'Digit5'), { Numpad5: 'num5', Digit5: 'ok' },
    'the character spelling of the same key goes with it')
  assert.deepEqual(unbindAction(bindings, 'ok'), { ArrowUp: 'up' })
})

test('global bindings complete from the engine defaults, save as whole maps and announce the change', () => {
  const storage = memoryStorage()
  const defaults = { keyboard: { Enter: 'ok' }, gamepad: { 'button:0': 'ok' } }
  assert.deepEqual(readGlobalBindings('phone', defaults, storage), defaults)
  const events = []
  writeGlobalBindings('phone', { keyboard: {}, gamepad: { 'button:1': 'ok' } }, { storage, target: { dispatchEvent: (event) => events.push(event.detail) } })
  assert.deepEqual(JSON.parse(storage.getItem(globalBindingsKey('phone'))), { keyboard: {}, gamepad: { 'button:1': 'ok' } })
  assert.deepEqual(readGlobalBindings('phone', defaults, storage), { keyboard: {}, gamepad: { 'button:1': 'ok' } }, 'an emptied map stays empty')
  assert.equal(events[0].family, 'phone')
})

test('a held gamepad control is named as the engine names it', () => {
  assert.equal(heldGamepadControl([null, { buttons: [{ pressed: false }, { pressed: true }], axes: [] }]), 'button:1')
  assert.equal(heldGamepadControl([{ buttons: [], axes: [0, 0.9] }]), 'axis:1:+')
  assert.equal(heldGamepadControl([{ buttons: [], axes: [0.3] }]), null)
})

test('tapping a preview key picks the action it stands for', () => {
  assert.equal(previewAction('phone', { value: 'num5' }), 'num5')
  assert.equal(previewAction('phone', { value: 'dpad' }), null)
  assert.equal(previewAction('flash', { id: 'flash-a', value: 'Space' }), 'a')
  assert.equal(previewAction('flash', { id: 'flash-dpad', value: 'ArrowLeft' }), 'left')
})

test('every screen keyboard yields its pieces: whole in portrait, halves or whole in landscape', async () => {
  const { keypadPieces, SCREEN_KEYPADS } = await import('./system.js')
  assert.equal(SCREEN_KEYPADS.length, 8)
  for (const keypad of SCREEN_KEYPADS) {
    const portrait = keypadPieces(keypad.id, 'portrait')
    assert.equal(portrait.length, 1, keypad.id)
    assert.ok(portrait[0].layout.keys.length > 0, keypad.id)
    const landscape = keypadPieces(keypad.id, 'landscape')
    assert.equal(landscape.length, keypad.split ? 2 : 1, keypad.id)
    const keys = landscape.reduce((sum, item) => sum + item.layout.keys.length, 0)
    assert.equal(keys, getLayoutKeys(keypad.landscape), `${keypad.id} halves keep every key`)
  }
  assert.deepEqual(keypadPieces('dpad-abxy', 'landscape').map((item) => item.layout.keys.map((key) => key.block)[0]), ['dpad', 'abxy'])
})

import { getLayout } from './layouts.js'
function getLayoutKeys(id) { return getLayout(id).keys.length }

test('a screen key means the same thing in every runtime family', async () => {
  const { flashCodeOf, phoneActionOf } = await import('./system.js')
  const bindings = { ArrowUp: 'up', Digit5: 'num5', KeyQ: 'choice' }
  assert.equal(phoneActionOf({ value: 'num5' }, bindings), 'num5', 'T9 keys are actions')
  assert.equal(phoneActionOf({ keyId: 'key-q', value: 'KeyQ' }, bindings), 'choice', 'QWERTY keys follow the key mapping')
  assert.equal(phoneActionOf({ keyId: 'key-z', value: 'KeyZ' }, bindings), null)
  assert.equal(phoneActionOf({ keyId: 'button-a', value: 'KeyA' }, bindings), 'ok', 'controller buttons have fixed meanings')
  const keys = { directions: 'wasd', ok: 'Enter', a: 'Space', b: 'KeyX' }
  assert.deepEqual(['up', 'ok', 'choice', 'num7', 'star', 'ret'].map((value) => flashCodeOf({ value }, keys)),
    ['KeyW', 'Enter', 'Space', 'Digit7', 'NumpadMultiply', 'Escape'])
  assert.equal(flashCodeOf({ value: 'KeyJ' }, keys), 'KeyJ')
  assert.equal(flashCodeOf({ value: 'Multiply' }, keys), 'NumpadMultiply')
})

test('「横屏左右互换」 trades the T9 halves; the default and portrait stay as they were', async () => {
  const { keypadPieces } = await import('./system.js')
  const sides = (pieces) => pieces.map(({ piece, part, origin }) => ({ piece, part, origin }))
  const swapped = keypadPieces('t9', 'landscape', { swap: true })
  assert.deepEqual(sides(swapped), [
    { piece: 'landscape:nav', part: 'right', origin: 'right center' },
    { piece: 'landscape:actions', part: 'left', origin: 'left center' },
  ])
  assert.ok(swapped[0].layout.keys.some((item) => item.shape === 'wheel'), 'the nav half keeps the wheel')
  assert.ok(swapped[1].layout.keys.some((item) => item.value === 'num5'), 'the other half keeps the digits')
  assert.deepEqual(sides(keypadPieces('t9', 'landscape')), [
    { piece: 'landscape:nav', part: 'left', origin: 'left center' },
    { piece: 'landscape:actions', part: 'right', origin: 'right center' },
  ])
  assert.deepEqual(sides(keypadPieces('t9', 'portrait', { swap: true })), [{ piece: 'portrait:full', part: 'full', origin: 'center bottom' }])
})

test('a game\'s touch layout reorders the digits, reassigns keys and turns the wheel of the T9 keypad', async () => {
  const { withTouchLayout } = await import('./system.js')
  const layout = getLayout('t9-portrait')
  assert.equal(withTouchLayout(layout, null), layout)

  const digits = (keys) => keys.filter((item) => item.group === 'numpad')
  const original = digits(layout.keys)
  const numbers = ['2', '1', '3', '4', '5', '6', '7', '8', '9', 'star', '0', 'pound']
  const reordered = digits(withTouchLayout(layout, { numbers }).keys)
  const legends = (keys) => keys.map(({ value, label, secondaryLegend }) => ({ value, label, secondaryLegend }))
  assert.deepEqual(legends(reordered.slice(0, 2)), [
    { value: 'num2', label: '2', secondaryLegend: 'abc' },
    { value: 'num1', label: '1', secondaryLegend: '.,?' },
  ])
  assert.deepEqual(reordered.map((item) => item.x), original.map((item) => item.x), 'every slot keeps its place')
  assert.deepEqual(legends(reordered.slice(2)), legends(original.slice(2)))

  const choice = withTouchLayout(layout, { actions: { choice: 'ok' } }).keys.find((item) => item.id === 'choice')
  assert.equal(choice.value, 'ok')
  assert.equal(choice.label, '确认')
  assert.equal(choice.icon, undefined)

  const visualDpad = (direction) => ({ up: 'up', right: 'left', down: 'down', left: 'right' })[direction]
  const wheel = withTouchLayout(layout, { dpad: 'mirror' }, visualDpad).keys.find((item) => item.shape === 'wheel').wheel
  assert.equal(wheel.right, 'left')
  assert.equal(wheel.left, 'right')
  assert.equal(wheel.center, 'ok')

  // A turned D-pad: each wheel position presses the slot TouchLayout.visualDpad gives for it, as the classic keypad's
  // touchpad.js does (rotate-cw: up -> left, right -> up, down -> right, left -> down). Mirror cannot tell the two apart.
  const rotateCw = (position) => ({ up: 'left', right: 'up', down: 'right', left: 'down' })[position]
  const turned = withTouchLayout(layout, { dpad: 'rotate-cw' }, rotateCw).keys.find((item) => item.shape === 'wheel').wheel
  assert.deepEqual({ up: turned.up, right: turned.right, down: turned.down, left: turned.left }, { up: 'left', right: 'up', down: 'right', left: 'down' })
})

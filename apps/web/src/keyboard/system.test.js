import test from 'node:test'
import assert from 'node:assert/strict'
import { captureChord, controlName, familyForRuntime, heldGamepadControls } from './system.js'

test('every runtime belongs to one keyboard family', () => {
  assert.equal(familyForRuntime('j2me').id, 'phone')
  assert.equal(familyForRuntime('maopao').id, 'phone')
  assert.equal(familyForRuntime('flash').id, 'flash')
  assert.equal(familyForRuntime('html5').id, 'flash')
  assert.equal(familyForRuntime('libretro').id, 'libretro')
  assert.equal(familyForRuntime('local-revival'), null)
})

test('controls read as what is printed on the key or the controller', () => {
  assert.deepEqual(['KeyJ', 'Digit3', 'Numpad5', 'ArrowUp', 'button:0', 'button:4', 'button:12', 'axis:1:-', 'screen:choice', 'F13'].map((control) => controlName(control)),
    ['J', '3', '小键盘 5', '↑', 'A', 'LB', '十字键上', '左摇杆上', '屏幕 左软键', 'F13'])
  assert.deepEqual(['button:0', 'axis:1:-'].map((control) => controlName(control, { standard: false })), ['手柄按钮 1', '摇杆轴 2 负向'])
  assert.equal(['screen:a', 'screen:up', 'screen:num5', 'screen:key-w', 'screen:x', 'screen:start', 'screen:gone'].map((control) => controlName(control, { family: 'flash' })).join(), '屏幕 A 键,屏幕 上,屏幕 5,屏幕 W,屏幕 X 键,屏幕 开始键,屏幕 gone')
})

test('held gamepad controls are named as the engine names them', () => {
  assert.deepEqual(heldGamepadControls([null, { buttons: [{ pressed: true }, { pressed: true }], axes: [0, 0.9, 0.3] }]), ['button:0', 'button:1', 'axis:1:+'])
})

test('a chord capture collects what is pressed until everything is let go, and ignores what was already held', () => {
  const listeners = new Map()
  let poll = null
  let buttons = [4]
  const win = {
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type) => listeners.delete(type),
    setInterval: (callback) => { poll = callback; return 1 },
    clearInterval: () => { poll = null },
    navigator: { getGamepads: () => [{ buttons: Array.from({ length: 6 }, (_, index) => ({ pressed: buttons.includes(index) })), axes: [] }] },
  }
  const key = (type, code, repeat = false) => listeners.get(type)({ type, code, repeat, preventDefault() {}, stopImmediatePropagation() {} })
  const echoes = []
  const done = []
  const capture = captureChord({ win, onChange: (controls) => echoes.push(controls.join('+')), onDone: (controls) => done.push(controls) })
  key('keydown', 'Enter', true) // the key that opened the capture, still down
  key('keyup', 'Enter')
  poll()
  buttons = [0]
  poll()
  capture.press('screen:up')
  key('keydown', 'KeyJ')
  key('keyup', 'KeyJ')
  capture.release('screen:up')
  assert.deepEqual(done, [], 'the pad button is still held')
  buttons = []
  poll()
  assert.deepEqual(echoes, ['button:0', 'button:0+screen:up', 'button:0+screen:up+KeyJ'])
  assert.deepEqual(done, [['button:0', 'screen:up', 'KeyJ']])
  assert.equal(listeners.size, 0)
  assert.equal(poll, null)

  captureChord({ win, onChange: () => {}, onDone: (controls) => done.push(controls) })
  for (const code of ['KeyA', 'KeyB']) key('keydown', code)
  listeners.get('blur')()
  key('keyup', 'KeyA')
  for (const code of ['KeyW', 'KeyX', 'KeyY', 'KeyZ']) key('keydown', code)
  for (const code of ['KeyW', 'KeyX', 'KeyY', 'KeyZ']) key('keyup', code)
  assert.deepEqual(done[1], ['KeyW', 'KeyX', 'KeyY'], 'lost focus starts over; a fourth control does not count')
})

test('every screen keyboard yields its pieces: whole in portrait, halves or whole in landscape', async () => {
  const { keypadPieces, SCREEN_KEYPADS } = await import('./system.js')
  assert.equal(SCREEN_KEYPADS.length, 14)
  assert.deepEqual(SCREEN_KEYPADS.filter(({ id }) => id.startsWith('gamepad')).map(({ id }) => id), ['gamepad', 'gamepad-4', 'gamepad-6'])
  assert.deepEqual(SCREEN_KEYPADS.filter(({ id }) => id.startsWith('retro-')).map(({ id }) => id), ['retro-nes', 'retro-gb', 'retro-gba', 'retro-six'])
  const { KEYPAD_FAMILIES } = await import('../runtime/keypad-prefs.js')
  assert.ok(KEYPAD_FAMILIES.phone.styles.includes('gamepad-4') && KEYPAD_FAMILIES.phone.styles.includes('gamepad-6'))
  assert.ok(KEYPAD_FAMILIES.flash.styles.includes('gamepad-4') && KEYPAD_FAMILIES.flash.styles.includes('gamepad-6'))
  assert.deepEqual(KEYPAD_FAMILIES.libretro.styles.slice(0, 5), ['retro-nes', 'retro-gb', 'retro-gba', 'retro-six', 'gamepad-6'])
  assert.equal(new Set(KEYPAD_FAMILIES.libretro.styles).size, KEYPAD_FAMILIES.libretro.styles.length, 'libretro styles have no duplicates')
  for (const family of ['phone', 'flash']) {
    assert.equal(KEYPAD_FAMILIES[family].styles.some((id) => id.startsWith('retro-')), false, `${family} keeps its own keypad list`)
  }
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
  assert.deepEqual(['flash-a', 'flash-b', 'gamepad-x', 'gamepad-y', 'gamepad-start', 'gamepad-select'].map((keyId) => phoneActionOf({ keyId, value: 'KeyQ' }, bindings)),
    ['ok', 'back', 'choice', 'clear', 'ret', 'star'], 'the gamepad covers both soft keys, clear, return and *')
  assert.deepEqual(['up', 'ok', 'choice', 'num7', 'star', 'ret', 'KeyJ', 'Multiply', 'Numpad0'].map((value) => flashCodeOf({ value })),
    ['ArrowUp', 'Enter', 'Space', 'Digit7', 'NumpadMultiply', 'Escape', 'KeyJ', 'NumpadMultiply', 'Numpad0'])
})

test('「横屏左右互换」 trades the T9 halves; the default and portrait stay as they were', async () => {
  const { keypadPieces } = await import('./system.js')
  const sides = (pieces) => pieces.map(({ piece, part }) => ({ piece, part }))
  const swapped = keypadPieces('t9', 'landscape', { swap: true })
  assert.deepEqual(sides(swapped), [
    { piece: 'landscape:nav', part: 'right' },
    { piece: 'landscape:actions', part: 'left' },
  ])
  assert.ok(swapped[0].layout.keys.some((item) => item.shape === 'wheel'), 'the nav half keeps the wheel')
  assert.ok(swapped[1].layout.keys.some((item) => item.value === 'num5'), 'the other half keeps the digits')
  assert.deepEqual(sides(keypadPieces('t9', 'landscape')), [
    { piece: 'landscape:nav', part: 'left' },
    { piece: 'landscape:actions', part: 'right' },
  ])
  assert.deepEqual(sides(keypadPieces('t9', 'portrait', { swap: true })), [{ piece: 'portrait:full', part: 'full' }])
  assert.deepEqual(sides(keypadPieces('gamepad-6', 'portrait', { splitPortrait: true })), [
    { piece: 'portrait:nav', part: 'left' },
    { piece: 'portrait:actions', part: 'right' },
  ])
  assert.deepEqual(sides(keypadPieces('gamepad-6', 'portrait', { splitPortrait: true, swap: true })), [
    { piece: 'portrait:nav', part: 'right' },
    { piece: 'portrait:actions', part: 'left' },
  ])
  assert.ok(keypadPieces('gamepad-6', 'portrait', { splitPortrait: true }).every(({ corner }) => corner))
  assert.equal(keypadPieces('gamepad-6', 'portrait').length, 1, 'the docked gamepad stays one piece')
  assert.equal(keypadPieces('gamepad', 'portrait', { splitPortrait: true }).length, 1, 'the original gamepad never splits in portrait')
  const four = keypadPieces('gamepad-4', 'portrait', { splitPortrait: true })
  assert.deepEqual(four.map(({ piece, part, corner }) => ({ piece, part, corner })), [
    { piece: 'portrait:nav', part: 'left', corner: true },
    { piece: 'portrait:actions', part: 'right', corner: true },
  ])
  const land = keypadPieces('gamepad-6', 'landscape')
  assert.deepEqual(land.map(({ piece, part, corner }) => ({ piece, part, corner })), [
    { piece: 'landscape:nav', part: 'left', corner: true },
    { piece: 'landscape:actions', part: 'right', corner: true },
  ])
  assert.deepEqual(land.map(({ layout }) => layout.keys.length), [1, 6])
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

test('a scheme\'s keys press what they were set to and say so; the others stay as they are', async () => {
  const { flashCodeOf, phoneActionOf, withKeyTargets } = await import('./system.js')
  const { keyUnits } = await import('./hit-test.js')
  const pad = getLayout('flash-portrait')
  assert.equal(withKeyTargets(pad, undefined, 'flash'), pad)
  const set = withKeyTargets(pad, { 'flash-a': 'Numpad0', 'flash-dpad:up': 'KeyW', 'flash-dpad:center': 'Space' }, 'flash')
  const units = Object.fromEntries(set.keys.flatMap(keyUnits).map((unit) => [unit.id, flashCodeOf(unit)]))
  assert.deepEqual(units, {
    'flash-dpad:up': 'KeyW', 'flash-dpad:down': 'ArrowDown', 'flash-dpad:left': 'ArrowLeft', 'flash-dpad:right': 'ArrowRight', 'flash-dpad:center': 'Space',
    'flash-a': 'Numpad0', 'flash-b': 'KeyX',
  })
  const key = (layout, id) => layout.keys.find((item) => item.id === id)
  assert.deepEqual([key(set, 'flash-a').label, key(set, 'flash-a').secondaryLegend, key(set, 'flash-dpad').label, key(set, 'flash-dpad').legends], ['A', '小键盘 0', '空格', { up: 'W' }])
  // On a phone the same pad's A can be any phone key, whatever the physical keyboard is set to.
  const phone = withKeyTargets(pad, { 'flash-a': 'num0' }, 'phone')
  assert.equal(phoneActionOf(keyUnits(key(phone, 'flash-a'))[0], { Space: 'ok' }), 'num0')
  const corner = key(withKeyTargets(getLayout('t9-portrait'), { choice: 'ok' }, 'phone'), 'choice')
  assert.deepEqual([corner.value, corner.label, corner.icon], ['ok', '确认', undefined])
})

test('every key of every on-screen keyboard sends a native key', async () => {
  const { flashCodeOf, keypadUnitIds, SCREEN_KEYPADS } = await import('./system.js')
  const { isNativeCode } = await import('./native-keys.js')
  const { keyUnits } = await import('./hit-test.js')
  for (const keypad of SCREEN_KEYPADS) {
    for (const unit of [keypad.portrait, keypad.landscape].flatMap((id) => getLayout(id).keys).flatMap(keyUnits)) {
      assert.ok(isNativeCode(flashCodeOf(unit)), `${keypad.id} ${unit.id}: ${flashCodeOf(unit)}`)
      assert.ok(keypadUnitIds(keypad.id).has(unit.id))
    }
  }
})

test('a Flash screen key is one control wherever it is drawn and whatever it sends; a phone\'s is the action', async () => {
  const { screenKeyOf } = await import('./system.js')
  const { keyUnits } = await import('./hit-test.js')
  const names = (id) => getLayout(id).keys.flatMap(keyUnits).map((unit) => screenKeyOf('flash', unit, 'Numpad0'))
  assert.deepEqual(names('flash-portrait'), ['up', 'down', 'left', 'right', 'ok', 'b', 'a'])
  assert.deepEqual(names('flash-landscape'), names('flash-portrait'))
  assert.deepEqual(names('flash-four-portrait'), ['up', 'down', 'left', 'right', 'ok', 'a', 'b', 'x', 'y'])
  assert.deepEqual(names('flash-six-portrait'), ['up', 'down', 'left', 'right', 'ok', 'a', 'b', 'x', 'y', 'start', 'select'])
  assert.deepEqual(names('retro-nes-portrait'), ['up', 'left', 'down', 'right', 'select', 'start', 'b', 'a'])
  assert.deepEqual(names('retro-gba-portrait'), ['l', 'up', 'left', 'down', 'right', 'select', 'start', 'b', 'a', 'r'])
  assert.deepEqual(names('retro-six-portrait'), ['l', 'up', 'left', 'down', 'right', 'select', 'start', 'x', 'y', 'a', 'b', 'r'])
  assert.deepEqual(names('t9-portrait').slice(0, 9), ['up', 'down', 'left', 'right', 'ok', 'a', 'b', 'ret', 'clear'])
  assert.deepEqual(names('dpad-abxy'), ['dpad-up', 'dpad-left', 'dpad-down', 'dpad-right', 'button-x', 'button-y', 'button-b', 'button-a'])
  assert.equal(screenKeyOf('phone', { id: 'flash-a' }, 'num0'), 'num0')
})

test('gamepads show only their key letters in phone and Flash games', async () => {
  const { familyLayout } = await import('./system.js')
  for (const [id, layoutName] of [['gamepad', 'flash-portrait'], ['gamepad-4', 'flash-four-portrait'], ['gamepad-6', 'flash-six-portrait']]) {
    const layout = getLayout(layoutName)
    for (const family of ['phone', 'flash']) {
      const shown = familyLayout(family, id, layout)
      assert.deepEqual(shown.keys.map(({ label }) => label), layout.keys.map(({ label }) => label))
      assert.ok(!shown.keys.some((key) => 'secondaryLegend' in key))
    }
  }
})


test('classic consoles map drawn gamepad keys and keyboard keys to libretro buttons', async () => {
  const { applyLibretroTargets, libretroTargetOf, LIBRETRO_DEFAULT_TRIGGERS } = await import('./libretro-input.js')
  const { screenTargetOf, targetLabel } = await import('./system.js')
  assert.equal(screenTargetOf('libretro', { id: 'flash-a', keyId: 'flash-a', value: 'Space' }), 'KeyZ')
  assert.equal(screenTargetOf('libretro', { id: 'flash-b', keyId: 'flash-b', value: 'KeyX' }), 'KeyX')
  assert.equal(screenTargetOf('libretro', { id: 'gamepad-x', keyId: 'gamepad-x', value: 'KeyZ' }), 'KeyS')
  assert.equal(screenTargetOf('libretro', { id: 'gamepad-y', keyId: 'gamepad-y', value: 'KeyC' }), 'KeyA')
  assert.equal(screenTargetOf('libretro', { id: 'gamepad-select', keyId: 'gamepad-select', value: 'Escape' }), 'KeyV')
  assert.equal(libretroTargetOf({ id: 'key-z', keyId: 'key-z', value: 'KeyZ' }), 'KeyZ')
  assert.equal(libretroTargetOf({ id: 'key-space', keyId: 'key-space', value: 'Space' }), null)
  assert.equal(libretroTargetOf({ id: 'dpad:up', keyId: 'dpad', value: 'up' }), 'ArrowUp')
  assert.equal(libretroTargetOf({ id: 'dpad:center', keyId: 'dpad', value: 'ok' }), 'Enter')
  assert.equal(libretroTargetOf({ id: 'choice', keyId: 'choice', value: 'choice' }), null, 'unmapped phone keys stay unmapped')
  assert.equal(libretroTargetOf({ id: 'num5', keyId: 'num5', value: 'num5' }), null)
  assert.equal(screenTargetOf('libretro', { id: 'gamepad-l', keyId: 'gamepad-l', value: 'KeyQ' }), 'KeyQ')
  assert.equal(screenTargetOf('libretro', { id: 'console-up', keyId: 'console-up', value: 'ArrowUp' }), 'ArrowUp')
  assert.equal(targetLabel('libretro', 'KeyZ'), 'A')
  assert.equal(targetLabel('libretro', 'Enter'), '开始')
  assert.equal(targetLabel('libretro', 'KeyQ'), 'L')
  assert.equal(screenTargetOf('flash', { id: 'flash-a', value: 'Space' }), 'Space')
  const { getLayout } = await import('./layouts.js')
  const mapped = applyLibretroTargets(getLayout('flash-six-portrait'), {})
  const values = Object.fromEntries(mapped.keys.map((key) => [key.id, [key.value, key.secondaryLegend]]))
  assert.deepEqual(values['flash-a'], ['KeyZ', undefined])
  assert.deepEqual(values['gamepad-x'], ['KeyS', undefined])
  assert.deepEqual(values['gamepad-y'], ['KeyA', undefined])
  assert.deepEqual(values['gamepad-select'], ['KeyV', undefined])
  assert.equal(LIBRETRO_DEFAULT_TRIGGERS.KeyZ.some((chord) => chord.includes('button:0')), true)
})

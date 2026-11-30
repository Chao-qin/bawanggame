import test from 'node:test'
import assert from 'node:assert/strict'
import { byNativeOrder, CONTROL_GROUPS, isNativeCode, keyName, keyOfCode, placeKeys, targetGroups } from './native-keys.js'

test('no two keys of a native keyboard overlap or share a place, and each key is on one keyboard', () => {
  const seen = new Set()
  for (const group of [...CONTROL_GROUPS, targetGroups('phone')[0]]) {
    const { columns, rows, keys } = placeKeys(group)
    for (const [index, key] of keys.entries()) {
      assert.ok(!seen.has(key.key), key.key)
      seen.add(key.key)
      assert.ok(key.x + key.width <= columns + 1e-9 && key.y + key.height <= rows, key.key)
      for (const other of keys.slice(index + 1)) {
        const apart = key.x + key.width <= other.x + 1e-9 || other.x + other.width <= key.x + 1e-9 || key.y + key.height <= other.y || other.y + other.height <= key.y
        assert.ok(apart, `${key.key} and ${other.key}`)
      }
    }
  }
})

test('a phone has its own keypad first; a Flash game has none', () => {
  assert.deepEqual(['phone', 'flash'].map((family) => targetGroups(family)[0].id), ['phone', 'main'])
  assert.equal(isNativeCode('num0'), false)
  assert.equal(isNativeCode('constructor'), false)
  assert.equal(isNativeCode('button:0'), false)
})

test('the key a game reads for each code, and what each is called', () => {
  assert.deepEqual(['Space', 'KeyX', 'ShiftLeft', 'ControlLeft', 'Enter', 'ArrowUp', 'Numpad0', 'NumpadEnter', 'F5'].map(keyOfCode), [' ', 'x', 'Shift', 'Control', 'Enter', 'ArrowUp', '0', 'Enter', 'F5'])
  assert.deepEqual(['Numpad0', 'NumpadEnter', 'Digit0', 'BracketLeft', 'ShiftLeft', 'F5'].map((code) => keyName(code)), ['小键盘 0', '小键盘 Enter', '0', '[', '左 Shift', 'F5'])
  assert.deepEqual(['Numpad0', 'ShiftRight'].map((code) => keyName(code, { cap: true })), ['0', 'Shift'])
  assert.deepEqual(['KeyA', 'Digit1', 'ArrowDown', 'ArrowUp'].sort(byNativeOrder), ['ArrowUp', 'ArrowDown', 'Digit1', 'KeyA'])
})

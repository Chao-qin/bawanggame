import { LIBRETRO_ACTIONS } from './libretro-input.js'

// The native keys a drawn or physical key can be set to: a standard keyboard, its numeric keypad, a phone keypad and a
// standard gamepad, as the pickers draw them (KeyPicker.jsx). No scheme changes them. Keyboard keys are event.code values.
// A row is [key, width, height] cells from its left edge; a null key is a gap.
const keys = (prefix, characters) => [...characters].map((character) => [`${prefix}${character}`])

const MAIN = [
  keys('Digit', '1234567890'),
  keys('Key', 'QWERTYUIOP'),
  [[null, 0.5], ...keys('Key', 'ASDFGHJKL')],
  [['ShiftLeft', 1.5], ...keys('Key', 'ZXCVBNM'), ['Backspace', 1.5]],
  [['ControlLeft', 1.5], ['AltLeft', 1.5], ['Space', 4.5], ['Enter', 2.5]],
]
const NAVIGATION = [
  [['Escape', 2], ['Tab', 2], ['CapsLock', 2], [null, 1.5], ['ArrowUp', 1.5]],
  [['Insert', 2], ['Home', 2], ['PageUp', 2], ['ArrowLeft', 1.5], ['ArrowDown', 1.5], ['ArrowRight', 1.5]],
  [['Delete', 2], ['End', 2], ['PageDown', 2], ['Pause', 1.5], ['PrintScreen', 1.5], ['ScrollLock', 1.5]],
  ['F1', 'F2', 'F3', 'F4', 'F5', 'F6'].map((code) => [code, 1.75]),
  ['F7', 'F8', 'F9', 'F10', 'F11', 'F12'].map((code) => [code, 1.75]),
]
const NUMPAD = [
  [['NumLock'], ['NumpadDivide'], ['NumpadMultiply'], ['NumpadSubtract']],
  [['Numpad7'], ['Numpad8'], ['Numpad9'], ['NumpadAdd', 1, 2]],
  [['Numpad4'], ['Numpad5'], ['Numpad6']],
  [['Numpad1'], ['Numpad2'], ['Numpad3'], ['NumpadEnter', 1, 2]],
  [['Numpad0', 2], ['NumpadDecimal']],
]
const SYMBOLS = [
  [['Backquote'], ['Minus'], ['Equal'], ['BracketLeft'], ['BracketRight'], ['Backslash']],
  [['Semicolon'], ['Quote'], ['Comma'], ['Period'], ['Slash'], ['ContextMenu']],
  [['ShiftRight', 2], ['ControlRight', 2], ['AltRight', 2]],
  [['MetaLeft', 3], ['MetaRight', 3]],
]
const PHONE = [
  [['choice'], ['up'], ['back']],
  [['left'], ['ok'], ['right']],
  [['ret'], ['down'], ['clear']],
  ...[['num1', 'num2', 'num3'], ['num4', 'num5', 'num6'], ['num7', 'num8', 'num9'], ['star', 'num0', 'pound']].map((row) => row.map((action) => [action])),
]
const button = (index, width) => [`button:${index}`, width ?? 1]
const PAD = [
  [button(4, 2), button(6, 2), [null, 2], button(7, 2), button(5, 2)],
  [[null, 1.5], button(12, 1.5), [null, 1.5], button(8, 2), [null, 1], button(3, 1.5)],
  [button(14, 1.5), [null, 1.5], button(15, 1.5), button(9, 2), button(2, 1.5), [null, 0.5], button(1, 1.5)],
  [[null, 1.5], button(13, 1.5), [null, 1.5], button(16, 2), [null, 1], button(0, 1.5)],
  [['axis:0:-', 2], ['axis:1:-', 2], button(10, 2), ['axis:1:+', 2], ['axis:0:+', 2]],
  [['axis:2:-', 2], ['axis:3:-', 2], button(11, 2), ['axis:3:+', 2], ['axis:2:+', 2]],
]

const group = (id, label, rows) => Object.freeze({ id, label, rows })
const KEYBOARD_GROUPS = [
  group('main', '字母数字', MAIN), group('numpad', '数字小键盘', NUMPAD), group('navigation', '方向与功能', NAVIGATION), group('symbols', '符号', SYMBOLS),
]
const PHONE_GROUP = group('phone', '九宫格', PHONE)
const CONSOLE_ROWS = [
  [['KeyQ'], ['KeyV'], ['Enter'], ['KeyE']],
  [[null, 1], ['ArrowUp', 2], [null, 1]],
  [['ArrowLeft'], ['ArrowDown'], ['ArrowRight']],
  LIBRETRO_ACTIONS.filter(([id]) => ['KeyZ', 'KeyX', 'KeyS', 'KeyA'].includes(id)).map(([id]) => [id]),
]
const CONSOLE_GROUP = group('console', '主机按键', CONSOLE_ROWS)

/** The keyboards a key's target is picked on, the family's own first. */
export const targetGroups = (family) => (family === 'phone' ? [PHONE_GROUP, ...KEYBOARD_GROUPS]
  : family === 'libretro' ? [CONSOLE_GROUP] : KEYBOARD_GROUPS)
/** Where a control (a key or button of a device) is picked when the device is not at hand. */
export const CONTROL_GROUPS = Object.freeze([...KEYBOARD_GROUPS, group('pad', '手柄', PAD)])

/** A group's keys placed on a grid of `columns` units: { key, x, y, width, height }. */
export function placeKeys({ rows }) {
  const placed = rows.flatMap((row, y) => {
    let x = 0
    return row.map(([key, width = 1, height = 1]) => {
      const cell = { key, x, y, width, height }
      x += width
      return cell
    })
  })
  return { columns: Math.max(...placed.map(({ x, width }) => x + width)), rows: rows.length, keys: placed.filter(({ key }) => key) }
}

const CODES = KEYBOARD_GROUPS.flatMap(({ rows }) => rows.flat().map(([code]) => code)).filter(Boolean)
const ORDER = new Map(CODES.map((code, index) => [code, index]))
export const isNativeCode = (code) => ORDER.has(code)
/** Arrow keys first, then as the keyboards are laid out. */
export const byNativeOrder = (a, b) => b.startsWith('Arrow') - a.startsWith('Arrow') || ORDER.get(a) - ORDER.get(b)

const CODE_KEYS = Object.freeze({
  Space: ' ', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Control', ControlRight: 'Control',
  AltLeft: 'Alt', AltRight: 'Alt', MetaLeft: 'Meta', MetaRight: 'Meta', Backquote: '`', Minus: '-', Equal: '=',
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
  NumpadMultiply: '*', NumpadAdd: '+', NumpadDivide: '/', NumpadSubtract: '-', NumpadDecimal: '.', NumpadEnter: 'Enter',
})

/** The `key` a game reads for a keyboard code. */
export function keyOfCode(code) {
  if (CODE_KEYS[code]) return CODE_KEYS[code]
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase()
  if (/^(Digit|Numpad)\d$/.test(code)) return code.slice(-1)
  return code
}

const KEY_NAMES = Object.freeze({
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: '空格', Escape: 'Esc', Backspace: '退格',
  ShiftLeft: '左 Shift', ShiftRight: '右 Shift', ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl', AltLeft: '左 Alt', AltRight: '右 Alt',
  MetaLeft: '左 Meta', MetaRight: '右 Meta', ContextMenu: '菜单键', CapsLock: 'Caps', PageUp: 'PgUp', PageDown: 'PgDn', PrintScreen: 'PrtSc',
  ScrollLock: 'ScrLk', NumLock: 'Num', SoftLeft: '左软键', SoftRight: '右软键',
})

/** What a keyboard key is called; `cap`: as it is printed on the key, for the keyboard it is drawn on says the rest. */
export function keyName(code, { cap = false } = {}) {
  if (cap && /^(Shift|Control|Alt)(Left|Right)$/.test(code)) return KEY_NAMES[code].slice(2)
  if (KEY_NAMES[code]) return KEY_NAMES[code]
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit\d$/.test(code)) return code.slice(5)
  const numpad = /^Numpad/.test(code) ? (/\d$/.test(code) ? code.slice(6) : CODE_KEYS[code]) : ''
  if (numpad) return cap ? numpad : `小键盘 ${numpad}`
  return CODE_KEYS[code] || code
}

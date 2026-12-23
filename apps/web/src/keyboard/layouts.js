const key = (id, label, value, x, y, width = 1, block = 'alpha', row = y, secondaryLegend) => ({
  id, label, value, x, y, width, height: 1, block, row, secondaryLegend,
})

const sequence = (items, y, startX = 0, block = 'alpha', row = y) => {
  let x = startX
  return items.map(([id, label, value, width = 1, secondaryLegend]) => {
    const item = key(id, label, value, x, y, width, block, row, secondaryLegend)
    x += width
    return item
  })
}

const topFunction = (withSystemKeys = true) => [
  key('escape', 'Esc', 'Escape', 0, 0, 1, 'function', 0),
  ...Array.from({ length: 12 }, (_, index) => {
    const n = index + 1
    const x = 2 + index + Math.floor(index / 4) * 0.5
    return key(`f${n}`, `F${n}`, `F${n}`, x, 0, 1, 'function', 0)
  }),
  ...(withSystemKeys ? [
    key('print-screen', 'PrtSc', 'PrintScreen', 15.5, 0, 1, 'function', 0),
    key('scroll-lock', 'ScrLk', 'ScrollLock', 16.5, 0, 1, 'function', 0),
    key('pause', 'Pause', 'Pause', 17.5, 0, 1, 'function', 0),
  ] : []),
]

const mainRows = () => [
  sequence([
    ['grave', '`', 'Backquote', 1, '~'], ['digit1', '1', 'Digit1', 1, '!'], ['digit2', '2', 'Digit2', 1, '@'],
    ['digit3', '3', 'Digit3', 1, '#'], ['digit4', '4', 'Digit4', 1, '$'], ['digit5', '5', 'Digit5', 1, '%'],
    ['digit6', '6', 'Digit6', 1, '^'], ['digit7', '7', 'Digit7', 1, '&'], ['digit8', '8', 'Digit8', 1, '*'],
    ['digit9', '9', 'Digit9', 1, '('], ['digit0', '0', 'Digit0', 1, ')'], ['minus', '-', 'Minus', 1, '_'],
    ['equal', '=', 'Equal', 1, '+'], ['backspace', 'Backspace', 'Backspace', 2],
  ], 1, 0, 'alpha', 1),
  sequence([
    ['tab', 'Tab', 'Tab', 1.5], ...'QWERTYUIOP'.split('').map((letter) => [`key-${letter.toLowerCase()}`, letter, `Key${letter}`]),
    ['bracket-left', '[', 'BracketLeft'], ['bracket-right', ']', 'BracketRight'], ['backslash', '\\', 'Backslash', 1.5],
  ], 2, 0.25, 'alpha', 2),
  sequence([
    ['caps-lock', 'Caps', 'CapsLock', 1.75], ...'ASDFGHJKL'.split('').map((letter) => [`key-${letter.toLowerCase()}`, letter, `Key${letter}`]),
    ['semicolon', ';', 'Semicolon'], ['quote', "'", 'Quote'], ['enter', 'Enter', 'Enter', 2.25],
  ], 3, 0.5, 'alpha', 3),
  sequence([
    ['shift-left', 'Shift', 'ShiftLeft', 2.25], ...'ZXCVBNM'.split('').map((letter) => [`key-${letter.toLowerCase()}`, letter, `Key${letter}`]),
    ['comma', ',', 'Comma'], ['period', '.', 'Period'], ['slash', '/', 'Slash'], ['shift-right', 'Shift', 'ShiftRight', 2.75],
  ], 4, 0.75, 'alpha', 4),
  sequence([
    ['control-left', 'Ctrl', 'ControlLeft', 1.25], ['meta-left', 'Win', 'MetaLeft', 1.25], ['alt-left', 'Alt', 'AltLeft', 1.25],
    ['space', '', 'Space', 6.25], ['alt-right', 'Alt', 'AltRight', 1.25], ['meta-right', 'Win', 'MetaRight', 1.25],
    ['menu', 'Menu', 'ContextMenu', 1.25], ['control-right', 'Ctrl', 'ControlRight', 1.25],
  ], 5, 0, 'alpha', 5),
]

const standardKeys = () => {
  const rows = mainRows()
  const navRows = [
    [['insert', 'Ins', 'Insert'], ['home', 'Home', 'Home'], ['page-up', 'PgUp', 'PageUp']],
    [['delete', 'Del', 'Delete'], ['end', 'End', 'End'], ['page-down', 'PgDn', 'PageDown']],
  ]
  navRows.forEach((row, index) => rows[index].push(...sequence(row, index + 1, 16.5, 'navigation', index + 1)))
  const arrows = [
    key('arrow-up', '↑', 'ArrowUp', 21.5, 4, 1, 'arrows', 4),
    key('arrow-left', '←', 'ArrowLeft', 20.5, 5, 1, 'arrows', 5),
    key('arrow-down', '↓', 'ArrowDown', 21.5, 5, 1, 'arrows', 5),
    key('arrow-right', '→', 'ArrowRight', 22.5, 5, 1, 'arrows', 5),
  ]
  const numpadRows = [
    [['num-lock', 'Num', 'NumLock'], ['divide', '/', 'Divide'], ['multiply', '*', 'Multiply'], ['subtract', '-', 'Subtract']],
    [['numpad7', '7', 'Digit7'], ['numpad8', '8', 'Digit8'], ['numpad9', '9', 'Digit9'], ['add', '+', 'Add']],
    [['numpad4', '4', 'Digit4'], ['numpad5', '5', 'Digit5'], ['numpad6', '6', 'Digit6']],
    [['numpad1', '1', 'Digit1'], ['numpad2', '2', 'Digit2'], ['numpad3', '3', 'Digit3'], ['numpad-enter', 'Enter', 'Enter']],
    [['numpad0', '0', 'Digit0', 2], ['decimal', '.', 'Decimal']],
  ]
  const numpad = numpadRows.flatMap((items, index) => {
    const y = index + 1
    const keys = sequence(items, y, 24.5, 'numpad', y)
    if (index === 1) keys[keys.length - 1].height = 2
    if (index === 3) keys[keys.length - 1].height = 2
    if (index === 4) keys[1].x = 26.5
    return keys
  })
  return [...topFunction(), ...rows.flat(), ...arrows, ...numpad]
}

const fullSize = standardKeys()
const tkl = fullSize.filter((item) => item.block !== 'numpad')
const compact75 = fullSize.filter((item) => item.block !== 'numpad' &&
  !['print-screen', 'scroll-lock', 'pause', 'insert', 'delete'].includes(item.id))

const sixtyPercent = (() => {
  const rows = mainRows()
  const keys = [...rows.flat()].map((item) => {
    if (item.id === 'shift-right') return { ...item, width: 2.25 }
    // Keep Esc on the number row so the 60% layout stays five rows tall.
    if (item.row === 1) return { ...item, x: item.x + 1 }
    return item
  })
  keys.push(key('escape', 'Esc', 'Escape', 0, 1, 1, 'alpha', 1))
  return keys.filter((item) => !['control-right'].includes(item.id))
})()

const dpadAbxy = [
  key('dpad-up', '↑', 'ArrowUp', 2, 0, 1.4, 'dpad', 0),
  key('dpad-left', '←', 'ArrowLeft', 0.5, 1.5, 1.4, 'dpad', 1),
  key('dpad-down', '↓', 'ArrowDown', 2, 1.5, 1.4, 'dpad', 1),
  key('dpad-right', '→', 'ArrowRight', 3.5, 1.5, 1.4, 'dpad', 1),
  key('button-x', 'X', 'KeyX', 8, 0, 1.5, 'abxy', 0),
  key('button-y', 'Y', 'KeyY', 9.5, 1.5, 1.5, 'abxy', 1),
  key('button-b', 'B', 'KeyB', 8, 3, 1.5, 'abxy', 2),
  key('button-a', 'A', 'KeyA', 6.5, 1.5, 1.5, 'abxy', 1),
]

const numpadValues = [
  ['num-lock', 'Num', 'NumLock'], ['divide', '/', 'Divide'], ['multiply', '*', 'Multiply'], ['subtract', '-', 'Subtract'],
  ['numpad7', '7', 'Digit7'], ['numpad8', '8', 'Digit8'], ['numpad9', '9', 'Digit9'], ['add', '+', 'Add'],
  ['numpad4', '4', 'Digit4'], ['numpad5', '5', 'Digit5'], ['numpad6', '6', 'Digit6'],
  ['numpad1', '1', 'Digit1'], ['numpad2', '2', 'Digit2'], ['numpad3', '3', 'Digit3'],
  ['numpad-enter', 'Enter', 'Enter'], ['numpad0', '0', 'Digit0', 2], ['decimal', '.', 'Decimal'],
]
const numpadPositions = [
  [0, 0], [1, 0], [2, 0], [3, 0],
  [0, 1], [1, 1], [2, 1], [3, 1],
  [0, 2], [1, 2], [2, 2],
  [0, 3], [1, 3], [2, 3], [3, 3],
  [0, 4], [2, 4],
]
const numericKeypad = numpadValues.map(([id, label, value, width], index) => {
  const [column, row] = numpadPositions[index]
  const item = key(id, label, value, column * 1.2, row * 1.2, width || 1, 'numpad', row)
  if (id === 'add' || id === 'numpad-enter') item.height = 2.2
  return item
})

// Candybar (T9) phone keypads. `value` is the runtime action that InputMapping understands (up/down/left/right/ok,
// choice/back soft keys, ret = end key, clear, star/pound, num0-9), so the J2ME and MRP runtimes can be driven
// by these layouts directly. `group` splits a layout into the halves a landscape game screen sits between.
const T9_DIGITS = [
  ['num1', '1', '.,?'], ['num2', '2', 'abc'], ['num3', '3', 'def'],
  ['num4', '4', 'ghi'], ['num5', '5', 'jkl'], ['num6', '6', 'mno'],
  ['num7', '7', 'pqrs'], ['num8', '8', 'tuv'], ['num9', '9', 'wxyz'],
  ['star', '*', '+'], ['num0', '0', '␣'], ['pound', '#', '⇧'],
]
// Each digit key's legends by its action, for a keypad whose numbers were reordered (keyboard/system.js).
export const T9_DIGIT_LEGENDS = Object.freeze(Object.fromEntries(T9_DIGITS.map(([id, label, legend]) => [id, Object.freeze({ label, legend })])))
const phoneKey = (id, label, x, y, width, height, block, group, secondaryLegend, extra) =>
  ({ ...key(id, label, id, x, y, width, block, 0, secondaryLegend), height, group, ...extra })

// The soft keys and the end/clear keys of a candybar phone. `tone` picks the legend colour, `indicator` draws the
// short bar a phone prints over its soft keys.
const t9SoftKeys = { indicator: true }
const t9Side = {
  choice: ['左软键', undefined, t9SoftKeys],
  back: ['右软键', undefined, t9SoftKeys],
  ret: ['挂机', undefined, { tone: 'danger' }],
  clear: ['C', '清除', { tone: 'warning' }],
}
// A function key is a corner block: its box reaches towards the wheel, but the inner corner is cut away by an arc
// concentric with the wheel. That gives the wheel almost the whole navigation area and leaves the four keys the
// corners. KeyboardCanvas.jsx draws the arc; hit-test.js presses only the part of the box outside it.
const T9_ARC_GAP = 0.04
// The four function keys are drawn as icons, not legends: check = left soft key, back = right soft key,
// end = end/hang-up key, clear = clear key. The label/value remain the runtime action and its accessible name.
export const T9_ICON = Object.freeze({ choice: 'check', back: 'back', ret: 'end', clear: 'clear' })
const t9Arc = (cx, cy, wheelSize) => ({ cx, cy, radius: wheelSize / 2 + T9_ARC_GAP })
const cornerKey = (id, x, y, width, height, corner, arc) => {
  const [label, legend, extra] = t9Side[id]
  return phoneKey(id, label, x, y, width, height, 'soft', 'nav', legend,
    { ...extra, shape: 'corner', corner, arc, icon: T9_ICON[id] })
}

// The 8-way direction wheel: one round key for up / down / left / right with OK at its hub (hit-test.js).
const navWheel = (x, y, size) => phoneKey('dpad', 'OK', x, y, size, size, 'dpad', 'nav', undefined, {
  value: 'dpad', shape: 'wheel', wheel: { up: 'up', down: 'down', left: 'left', right: 'right', center: 'ok' },
})

const t9Digits = ({ x, y, width, height, stepX, stepY }) => T9_DIGITS.map(([id, label, legend], index) =>
  phoneKey(id, label, x + (index % 3) * stepX, y + Math.floor(index / 3) * stepY, width, height, 'numpad', 'numpad', legend))

// Portrait: four corner function keys around a wheel that fills the navigation area. The keypad spans the phone's
// full width (7.4 design units), so the digit columns and the arc-cut corner keys reach the sides. The wheel takes
// 4.2 of those units: the function keys keep only the corners the wheel leaves, and the digit block below keeps its
// own key size — the keypad grows a little taller instead of squeezing the digits. KeyboardCanvas scales both axes
// uniformly, so the wheel stays round.
const PORTRAIT_DESIGN_WIDTH = 7.4
const PORTRAIT_WHEEL_SIZE = 4.2
const PORTRAIT_NAV_HEIGHT = 4.3
const PORTRAIT_WHEEL = { x: (PORTRAIT_DESIGN_WIDTH - PORTRAIT_WHEEL_SIZE) / 2, y: (PORTRAIT_NAV_HEIGHT - PORTRAIT_WHEEL_SIZE) / 2, size: PORTRAIT_WHEEL_SIZE }
const portraitArc = t9Arc(PORTRAIT_WHEEL.x + PORTRAIT_WHEEL.size / 2,
  PORTRAIT_WHEEL.y + PORTRAIT_WHEEL.size / 2, PORTRAIT_WHEEL.size)
const PORTRAIT_CORNER_WIDTH = 3.6
// Tall enough that the upper and lower function keys almost meet: the wide gap between them read as a dead zone.
const PORTRAIT_CORNER_HEIGHT = 2.1
const PORTRAIT_CORNER_RIGHT = PORTRAIT_DESIGN_WIDTH - PORTRAIT_CORNER_WIDTH
// Rounded: 4.3 - 2.1 is 2.1999999999999997 in floating point, which put the lower keys off the 2.2 grid.
const PORTRAIT_CORNER_BOTTOM = Math.round((PORTRAIT_NAV_HEIGHT - PORTRAIT_CORNER_HEIGHT) * 100) / 100
// The digit block: the same key size as before the wheel grew, starting just under the navigation area.
export const T9_PORTRAIT_DIGITS = Object.freeze({ x: 0, y: PORTRAIT_NAV_HEIGHT + 0.15, width: 2.4, height: 0.8, stepX: 2.5, stepY: 0.9 })
const t9Portrait = [
  navWheel(PORTRAIT_WHEEL.x, PORTRAIT_WHEEL.y, PORTRAIT_WHEEL.size),
  cornerKey('choice', 0, 0, PORTRAIT_CORNER_WIDTH, PORTRAIT_CORNER_HEIGHT, 'top-left', portraitArc),
  cornerKey('back', PORTRAIT_CORNER_RIGHT, 0, PORTRAIT_CORNER_WIDTH, PORTRAIT_CORNER_HEIGHT, 'top-right', portraitArc),
  cornerKey('ret', 0, PORTRAIT_CORNER_BOTTOM, PORTRAIT_CORNER_WIDTH, PORTRAIT_CORNER_HEIGHT, 'bottom-left', portraitArc),
  cornerKey('clear', PORTRAIT_CORNER_RIGHT, PORTRAIT_CORNER_BOTTOM, PORTRAIT_CORNER_WIDTH, PORTRAIT_CORNER_HEIGHT, 'bottom-right', portraitArc),
  ...t9Digits(T9_PORTRAIT_DIGITS),
]

// Landscape: the same four-corner arrangement in the left side column, digits on the right with a gap between the
// halves for the game screen. The wheel takes 2.3 of the 2.8 × 2.6 navigation half, so it dominates its column and
// the four function keys keep only the corners.
const LANDSCAPE_WHEEL = { x: 0.25, y: 0.15, size: 2.3 }
const landscapeArc = t9Arc(LANDSCAPE_WHEEL.x + LANDSCAPE_WHEEL.size / 2,
  LANDSCAPE_WHEEL.y + LANDSCAPE_WHEEL.size / 2, LANDSCAPE_WHEEL.size)
const t9Landscape = [
  navWheel(LANDSCAPE_WHEEL.x, LANDSCAPE_WHEEL.y, LANDSCAPE_WHEEL.size),
  cornerKey('choice', 0, 0, 1.3, 1.25, 'top-left', landscapeArc),
  cornerKey('back', 1.5, 0, 1.3, 1.25, 'top-right', landscapeArc),
  cornerKey('ret', 0, 1.35, 1.3, 1.25, 'bottom-left', landscapeArc),
  cornerKey('clear', 1.5, 1.35, 1.3, 1.25, 'bottom-right', landscapeArc),
  ...t9Digits({ x: 5.3, y: 0, width: 1.15, height: 0.9, stepX: 1.25, stepY: 0.98 }),
]

// The original gamepad: a direction wheel (OK = Enter at its hub) and A / B.
const flashWheel = (x, y, size) => phoneKey('flash-dpad', 'OK', x, y, size, size, 'dpad', 'nav', undefined, {
  value: 'dpad', shape: 'wheel', wheel: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', center: 'Enter' },
})
const flashAction = (id, label, value, legend, x, y, size) =>
  ({ ...phoneKey(id, label, x, y, size, size, 'abxy', 'actions', legend), value, radius: size / 2 })
const padSmall = (id, label, value, legend, x, y) => ({
  ...key(id, label, value, x, y, 1.3, 'abxy', 0, legend),
  height: 1.2, radius: 0.25, group: 'actions',
})
const flashPortrait = [
  flashWheel(0.3, 0.1, 3.4),
  flashAction('flash-b', 'B', 'KeyX', 'X', 4.1, 1.75, 1.5),
  flashAction('flash-a', 'A', 'Space', '空格', 5.75, 0.25, 1.5),
]
const flashLandscape = [
  flashWheel(0, 0, 2.6),
  flashAction('flash-b', 'B', 'KeyX', 'X', 5.2, 1.3, 1.2),
  flashAction('flash-a', 'A', 'Space', '空格', 6.6, 0.1, 1.2),
]

// The two new gamepads. `value` is the keyboard code the key sends to the Flash player; the secondary legend names
// that key so the player can see what each button is. On a phone the same keys press the phone actions
// (keyboard/system.js): A = 确认, B = 右软键, X = 左软键, Y = 清除, start = 返回, select = *.
// The action boxes stay 0.1 units apart on each axis, so their rectangular hit areas never overlap even though the
// keys are drawn round. The wheel is centred against the action block; a 0.3-unit gap keeps the thumbs apart.
const flashFour = [
  flashWheel(0, 0.45, 3.6),
  flashAction('flash-a', 'A', 'Space', '空格', 3.9, 1.5, 1.5),
  flashAction('flash-b', 'B', 'KeyX', 'X', 5.5, 3, 1.5),
  flashAction('gamepad-x', 'X', 'KeyZ', 'Z', 5.5, 0, 1.5),
  flashAction('gamepad-y', 'Y', 'KeyC', 'C', 7.1, 1.5, 1.5),
]
const flashSix = [
  flashWheel(0, 1.1, 3.6),
  flashAction('flash-a', 'A', 'Space', '空格', 3.9, 2.8, 1.5),
  flashAction('flash-b', 'B', 'KeyX', 'X', 5.5, 4.3, 1.5),
  flashAction('gamepad-x', 'X', 'KeyZ', 'Z', 5.5, 1.3, 1.5),
  flashAction('gamepad-y', 'Y', 'KeyC', 'C', 7.1, 2.8, 1.5),
  padSmall('gamepad-start', '开始', 'Enter', 'Enter', 4.9, 0),
  padSmall('gamepad-select', '选择', 'Escape', 'Esc', 6.3, 0),
]

// Classic-console keypads for the NES / GB / GBC / GBA games (keyboard/libretro-input.js reads the codes these keys
// carry). All four reuse the same control ids as the Flash gamepads for shared controls, so a scheme's screen-key
// mapping survives a switch between styles. A D-pad is four boxes instead of the wheel: console cross pads are not
// round, and a separate direction key can be pressed with another direction without sliding through a hub.
const consoleKey = (id, label, value, x, y, width, height, block, group, extra = {}) => ({
  ...key(id, label, value, x, y, width, block, 0), height, group, ...extra,
})
const consoleDpad = (x, y, unit = 1.1, gap = 0.1) => [
  consoleKey('console-up', '↑', 'ArrowUp', x + unit + gap, y, unit, unit, 'dpad', 'nav', { radius: 0.22 }),
  consoleKey('console-left', '←', 'ArrowLeft', x, y + unit + gap, unit, unit, 'dpad', 'nav', { radius: 0.22 }),
  consoleKey('console-down', '↓', 'ArrowDown', x + unit + gap, y + unit + gap, unit, unit, 'dpad', 'nav', { radius: 0.22 }),
  consoleKey('console-right', '→', 'ArrowRight', x + (unit + gap) * 2, y + unit + gap, unit, unit, 'dpad', 'nav', { radius: 0.22 }),
]
const consoleFace = (id, label, value, x, y, size = 1.15) =>
  consoleKey(id, label, value, x, y, size, size, 'abxy', 'actions', { radius: size / 2 })
const consolePill = (id, label, value, x, y, width = 1.6, height = 0.72, group = 'actions') =>
  consoleKey(id, label, value, x, y, width, height, 'soft', group, { radius: Math.min(0.35, height / 2) })

// NES / FC：十字方向键、挡位的选择 / 开始、横向排列的 B / A。
const retroNes = [
  ...consoleDpad(0, 0.55, 1.15, 0.1),
  consolePill('gamepad-select', '选择', 'KeyV', 3.95, 1.1, 1.7, 0.78),
  consolePill('gamepad-start', '开始', 'Enter', 3.95, 2.1, 1.7, 0.78),
  consoleFace('flash-b', 'B', 'KeyX', 6.0, 1.7, 1.25),
  consoleFace('flash-a', 'A', 'KeyZ', 7.3, 1.7, 1.25),
]
// GB / GBC：更紧凑的掌机排布，A / B 斜向错开。
const retroGb = [
  ...consoleDpad(0, 0.55, 1.15, 0.1),
  consolePill('gamepad-select', '选择', 'KeyV', 3.95, 1.35, 1.5, 0.68),
  consolePill('gamepad-start', '开始', 'Enter', 3.95, 2.2, 1.5, 0.68),
  consoleFace('flash-b', 'B', 'KeyX', 5.95, 2.25, 1.25),
  consoleFace('flash-a', 'A', 'KeyZ', 7.25, 1.25, 1.25),
]
// GBA：肩键 L / R 在顶部两角，中间是选择 / 开始，右侧 A / B 斜向排布。
const retroGba = [
  consolePill('gamepad-l', 'L', 'KeyQ', 0, 0, 1.8, 0.68, 'nav'),
  ...consoleDpad(0.25, 0.95, 1.1, 0.1),
  consolePill('gamepad-select', '选择', 'KeyV', 4.05, 1.45, 1.35, 0.68),
  consolePill('gamepad-start', '开始', 'Enter', 4.05, 2.3, 1.35, 0.68),
  consoleFace('flash-b', 'B', 'KeyX', 6.05, 2.25, 1.2),
  consoleFace('flash-a', 'A', 'KeyZ', 7.35, 1.25, 1.2),
  consolePill('gamepad-r', 'R', 'KeyE', 7.1, 0, 1.8, 0.68),
]
// 六键经典手柄：方向键、菱形 A / B / X / Y、肩键 L / R；GBA 用不到 X / Y 时也能当通用六键。
const retroSix = [
  consolePill('gamepad-l', 'L', 'KeyQ', 0, 0, 1.8, 0.68, 'nav'),
  ...consoleDpad(0.25, 1.0, 1.05, 0.1),
  consolePill('gamepad-select', '选择', 'KeyV', 3.85, 1.35, 1.4, 0.68),
  consolePill('gamepad-start', '开始', 'Enter', 3.85, 2.2, 1.4, 0.68),
  consoleFace('gamepad-x', 'X', 'KeyS', 6.6, 0.85, 1.1),
  consoleFace('gamepad-y', 'Y', 'KeyA', 5.4, 2.05, 1.1),
  consoleFace('flash-a', 'A', 'KeyZ', 7.8, 2.05, 1.1),
  consoleFace('flash-b', 'B', 'KeyX', 6.6, 3.25, 1.1),
  consolePill('gamepad-r', 'R', 'KeyE', 7.1, 0, 1.8, 0.68),
]

export const T9_PORTRAIT = 't9-portrait'
export const T9_LANDSCAPE = 't9-landscape'
export const FLASH_PORTRAIT = 'flash-portrait'
export const FLASH_LANDSCAPE = 'flash-landscape'
export const FLASH_FOUR_PORTRAIT = 'flash-four-portrait'
export const FLASH_FOUR_LANDSCAPE = 'flash-four-landscape'
export const FLASH_SIX_PORTRAIT = 'flash-six-portrait'
export const FLASH_SIX_LANDSCAPE = 'flash-six-landscape'
export const RETRO_NES_PORTRAIT = 'retro-nes-portrait'
export const RETRO_NES_LANDSCAPE = 'retro-nes-landscape'
export const RETRO_GB_PORTRAIT = 'retro-gb-portrait'
export const RETRO_GB_LANDSCAPE = 'retro-gb-landscape'
export const RETRO_GBA_PORTRAIT = 'retro-gba-portrait'
export const RETRO_GBA_LANDSCAPE = 'retro-gba-landscape'
export const RETRO_SIX_PORTRAIT = 'retro-six-portrait'
export const RETRO_SIX_LANDSCAPE = 'retro-six-landscape'

export const KEYBOARD_LAYOUTS = [
  { id: 'full-size', label: '全尺寸 104 键', type: 'physical', keys: fullSize },
  { id: 'tkl', label: 'TKL 87 键', type: 'physical', keys: tkl },
  { id: '75-percent', label: '75% 82 键', type: 'physical', keys: compact75 },
  { id: '60-percent', label: '60% 61 键', type: 'physical', keys: sixtyPercent },
  { id: 'dpad-abxy', label: '方向键 + ABXY', type: 'controller', keys: dpadAbxy },
  { id: 'numpad', label: '数字键盘', type: 'controller', keys: numericKeypad },
  { id: T9_PORTRAIT, label: '九宫格（竖屏）', type: 'phone', keys: t9Portrait },
  { id: T9_LANDSCAPE, label: '九宫格横屏（左方向 · 右数字）', type: 'phone', keys: t9Landscape },
  { id: FLASH_PORTRAIT, label: 'Flash 手柄（竖屏）', type: 'controller', keys: flashPortrait },
  { id: FLASH_LANDSCAPE, label: 'Flash 手柄（横屏）', type: 'controller', keys: flashLandscape },
  { id: FLASH_FOUR_PORTRAIT, label: '四键游戏手柄（竖屏）', type: 'controller', keys: flashFour },
  { id: FLASH_FOUR_LANDSCAPE, label: '四键游戏手柄（横屏）', type: 'controller', keys: flashFour },
  { id: FLASH_SIX_PORTRAIT, label: '六键游戏手柄（竖屏）', type: 'controller', keys: flashSix },
  { id: FLASH_SIX_LANDSCAPE, label: '六键游戏手柄（横屏）', type: 'controller', keys: flashSix },
  { id: RETRO_NES_PORTRAIT, label: '红白机手柄（竖屏）', type: 'controller', keys: retroNes },
  { id: RETRO_NES_LANDSCAPE, label: '红白机手柄（横屏）', type: 'controller', keys: retroNes },
  { id: RETRO_GB_PORTRAIT, label: 'GB / GBC 掌机手柄（竖屏）', type: 'controller', keys: retroGb },
  { id: RETRO_GB_LANDSCAPE, label: 'GB / GBC 掌机手柄（横屏）', type: 'controller', keys: retroGb },
  { id: RETRO_GBA_PORTRAIT, label: 'GBA 掌机手柄（竖屏）', type: 'controller', keys: retroGba },
  { id: RETRO_GBA_LANDSCAPE, label: 'GBA 掌机手柄（横屏）', type: 'controller', keys: retroGba },
  { id: RETRO_SIX_PORTRAIT, label: '六键经典手柄（竖屏）', type: 'controller', keys: retroSix },
  { id: RETRO_SIX_LANDSCAPE, label: '六键经典手柄（横屏）', type: 'controller', keys: retroSix },
]

export const getLayout = (id) => KEYBOARD_LAYOUTS.find((layout) => layout.id === id)

/** The size of the box around a layout's keys, in layout units. */
export function layoutSize({ keys }) {
  const left = Math.min(...keys.map((item) => item.x))
  const top = Math.min(...keys.map((item) => item.y))
  return { width: Math.max(...keys.map((item) => item.x + item.width)) - left, height: Math.max(...keys.map((item) => item.y + item.height)) - top }
}

/** The boxes of a layout's keys as fractions of the box around them all, and that box's width / height. */
export function keyBoxes(layout) {
  const { width, height } = layoutSize(layout)
  const left = Math.min(...layout.keys.map((item) => item.x))
  const top = Math.min(...layout.keys.map((item) => item.y))
  return { ratio: width / height, keys: layout.keys.map((item) => ({ left: (item.x - left) / width, top: (item.y - top) / height, width: item.width / width, height: item.height / height })) }
}

/** One half of a layout (the keys of `group`), as a layout of its own. */
export const layoutGroup = (layout, group) => ({ ...layout, id: `${layout.id}:${group}`, keys: layout.keys.filter((item) => item.group === group) })

const cornerIconCache = new WeakMap()

// Room kept between an icon and the key's edges, in layout units.
const ICON_MARGIN = 0.04
const ICON_GRID = 64

/** How far (x, y) — in the key's own units — is from the edge of the part of the key you can see: the box minus the
 *  disc the wheel cuts out of it. Negative outside that part. */
export function cornerClearance(item, x, y) {
  const { width, height, arc } = item
  const edges = Math.min(x, width - x, y, height - y) - ICON_MARGIN
  const wheel = Math.hypot(x - (arc.cx - item.x), y - (arc.cy - item.y)) - arc.radius
  return Math.min(edges, wheel)
}

/** Place each corner icon at the visual centre of what is left of its key, not at the box's geometric centre: the
 *  wheel cuts an arc out of the inner corner, so the box centre sits on (or next to) the cut. The visual centre is
 *  the centre of the largest circle that fits in the visible part; among near-equal centres the one closest to that
 *  part's centroid wins, so a long thin band does not pull the icon to one end. Everything is computed from the key's
 *  own box and arc on a grid symmetric about the box, so mirrored keys get mirrored icons. Keys are immutable and
 *  reused, so the result is cached. */
export function cornerIconLayout(item) {
  const cached = cornerIconCache.get(item)
  if (cached) return cached
  const { width, height } = item
  const samples = []
  let sumX = 0
  let sumY = 0
  for (let i = 0; i < ICON_GRID; i++) {
    for (let j = 0; j < ICON_GRID; j++) {
      const x = (width * (i + 0.5)) / ICON_GRID
      const y = (height * (j + 0.5)) / ICON_GRID
      const clearance = cornerClearance(item, x, y)
      if (clearance <= 0) continue
      samples.push({ x, y, clearance })
      sumX += x
      sumY += y
    }
  }
  const centroid = { x: sumX / samples.length, y: sumY / samples.length }
  const deepest = Math.max(...samples.map(({ clearance }) => clearance))
  const best = samples
    .filter(({ clearance }) => clearance >= deepest * 0.92)
    .reduce((a, b) => (Math.hypot(b.x - centroid.x, b.y - centroid.y) < Math.hypot(a.x - centroid.x, a.y - centroid.y) ? b : a))
  // The icon's square fits inside the circle of the clearance at its centre (half-diagonal = 0.71 × size).
  const size = Math.min(0.42, best.clearance * 1.2)
  const half = size / 2
  const result = {
    size,
    cx: best.x,
    cy: best.y,
    x: best.x - half,
    y: best.y - half,
    // A soft key's bar sits just above its icon, as a candybar phone prints it.
    indicator: { x: best.x - half, y: Math.max(ICON_MARGIN, best.y - half - 0.16), width: size, height: 0.05 },
    anchor: { x: best.x, y: best.y },
  }
  cornerIconCache.set(item, result)
  return result
}

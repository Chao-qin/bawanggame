// The keyboard system: every runtime keyboard family, its actions and keypads, and the names of the controls that
// press them. The input engine itself is runtime/j2me/input-mapping.js (window.InputMapping) and owns the default
// bindings; the player's key schemes are in schemes.js.
import { FLASH_LANDSCAPE, FLASH_PORTRAIT, getLayout, T9_DIGIT_LEGENDS, T9_ICON, T9_LANDSCAPE, T9_PORTRAIT } from './layouts.js'
import { RUNTIME_NAMES } from '../names.js'
import { directionCodes } from '../runtime/flash-keys.js'

export const INPUT_ENGINE_URL = '/runtime/j2me/input-mapping.js'
// How many controls a combination can have, as the engine counts them.
export const MAX_CHORD = 3

// Every on-screen keyboard the runtimes can show, drawn by KeyboardCanvas from the presets in layouts.js. `values`
// says what a key carries: 'action' (a phone action: up, ok, num5…) or 'code' (a keyboard code: ArrowUp, KeyZ…).
// A split keyboard sits in the two side columns of a landscape layout; a wide one stays whole.
export const SCREEN_KEYPADS = Object.freeze([
  { id: 't9', name: '九宫格键盘', description: '方向轮盘、软键与数字键', portrait: T9_PORTRAIT, landscape: T9_LANDSCAPE, values: 'action', split: true },
  { id: 'gamepad', name: '游戏手柄', description: '方向轮盘与 A / B 键', portrait: FLASH_PORTRAIT, landscape: FLASH_LANDSCAPE, values: 'code', split: true },
  { id: 'dpad-abxy', name: '方向键 + ABXY', description: '十字方向键与 A、B、X、Y', portrait: 'dpad-abxy', landscape: 'dpad-abxy', values: 'code', split: true },
  { id: 'numpad', name: '数字小键盘', description: '0–9 与运算键', portrait: 'numpad', landscape: 'numpad', values: 'code', split: false },
  { id: '60-percent', name: '60% 键盘', description: '61 键：字母、数字与常用键', portrait: '60-percent', landscape: '60-percent', values: 'code', split: false },
  { id: '75-percent', name: '75% 键盘', description: '82 键：加功能键与方向键', portrait: '75-percent', landscape: '75-percent', values: 'code', split: false },
  { id: 'tkl', name: 'TKL 键盘', description: '87 键：无数字小键盘', portrait: 'tkl', landscape: 'tkl', values: 'code', split: false },
  { id: 'full-size', name: '全尺寸键盘', description: '104 键完整键盘', portrait: 'full-size', landscape: 'full-size', values: 'code', split: false },
].map(Object.freeze))
// J2ME and MRP also keep their original DOM keypad (custom touch layouts live there).
export const CLASSIC_KEYPAD = Object.freeze({ id: 'classic', name: '经典键盘', description: '原来的圆形方向键，支持自定义触屏键位' })

export const screenKeypad = (id) => SCREEN_KEYPADS.find((keypad) => keypad.id === id) || null

// A split keyboard's halves: by the preset's own groups (T9, gamepad), else by its key blocks (D-pad | ABXY).
function halves(layout) {
  const field = layout.keys.some((item) => item.group) ? 'group' : 'block'
  const names = [...new Set(layout.keys.map((item) => item[field]))]
  return names.slice(0, 2).map((name) => ({ ...layout, id: `${layout.id}:${name}`, keys: layout.keys.filter((item) => item[field] === name) }))
}

/** The pieces a keyboard shows in a layout: one whole keyboard, or (split, landscape) a left and a right half —
 *  traded when `swap` (「横屏左右互换」). `piece` names the piece for its saved floating position. */
export function keypadPieces(id, orientation, { swap = false } = {}) {
  const keypad = screenKeypad(id)
  if (!keypad) return []
  const landscape = orientation === 'landscape'
  const layout = getLayout(landscape ? keypad.landscape : keypad.portrait)
  if (!landscape) return [{ piece: 'portrait:full', part: 'full', layout, origin: 'center bottom' }]
  if (!keypad.split) return [{ piece: 'landscape:full', part: 'wide', layout, origin: 'center bottom' }]
  const [left, right] = halves(layout)
  const [navSide, actionSide] = swap ? ['right', 'left'] : ['left', 'right']
  return [
    { piece: 'landscape:nav', part: navSide, layout: left, origin: `${navSide} center` },
    { piece: 'landscape:actions', part: actionSide, layout: right, origin: `${actionSide} center` },
  ]
}

// The per-game touch layout (runtime/j2me/touch-layout.js: 方向键朝向, 数字键顺序, 键位功能) is kept for the classic
// keypad and the drawn T9 keypad alike. touch-layout.js announces every change with this event.
export const TOUCH_LAYOUT_EVENT = 'xiaochao:touchlayout'
export const TOUCH_LAYOUT_STYLES = Object.freeze(['t9', 'classic'])
const T9_DIGIT_SLOTS = ['num1', 'num2', 'num3', 'num4', 'num5', 'num6', 'num7', 'num8', 'num9', 'star', 'num0', 'pound']
const digitSlot = (number) => (number === 'star' || number === 'pound' ? number : `num${number}`)

/** The T9 preset with a game's touch layout: digit keys in its order, the wheel turned as its D-pad choice
 *  (`visualDpad(position, touch)`, TouchLayout.visualDpad: the slot a wheel position presses, as the classic
 *  keypad's touchpad.js uses it), and every key pressing the action its slot is set to, with that action's legend. */
export function withTouchLayout(layout, touch, visualDpad) {
  if (!touch) return layout
  const act = (slot) => touch.actions?.[slot] || slot
  const legend = (action) => actionLabel('phone', action)
  return {
    ...layout,
    keys: layout.keys.map((item) => {
      if (item.shape === 'wheel' && item.wheel?.center === 'ok') {
        const wheel = { center: act('ok') }
        for (const position of ['up', 'down', 'left', 'right']) wheel[position] = act(visualDpad ? visualDpad(position, touch) : position)
        return { ...item, wheel, label: wheel.center === 'ok' ? item.label : legend(wheel.center) }
      }
      if (item.shape === 'corner') {
        const value = act(item.value)
        return value === item.value ? item : { ...item, value, label: legend(value), icon: T9_ICON[value] }
      }
      const index = T9_DIGIT_SLOTS.indexOf(item.value)
      if (index < 0) return item
      const slot = touch.numbers?.[index] == null ? item.value : digitSlot(touch.numbers[index])
      const value = act(slot)
      const digit = T9_DIGIT_LEGENDS[slot]
      return value === slot
        ? { ...item, value, label: digit.label, secondaryLegend: digit.legend }
        : { ...item, value, label: legend(value), secondaryLegend: undefined }
    }),
  }
}

const PHONE_ACTIONS = [
  ['up', '上'], ['down', '下'], ['left', '左'], ['right', '右'], ['ok', '确认'],
  ['choice', '左软键'], ['back', '右软键'], ['ret', '返回'], ['clear', '清除'],
  ['star', '*'], ['pound', '#'],
  ...Array.from({ length: 10 }, (_, digit) => [`num${digit}`, String(digit)]),
]
const FLASH_ACTIONS = [['up', '上'], ['down', '下'], ['left', '左'], ['right', '右'], ['ok', '确认'], ['a', 'A 键'], ['b', 'B 键']]

/** Each family names the runtimes it serves, the actions its keys press, and the keyboard the 「键盘」 page draws so
 *  an action can be picked by tapping its key. Every family can show any keyboard of SCREEN_KEYPADS. */
export const KEYBOARD_FAMILIES = Object.freeze({
  phone: Object.freeze({
    id: 'phone',
    name: '手机键盘',
    runtimes: Object.freeze(['j2me', 'maopao']),
    runtimeLabel: `${RUNTIME_NAMES.j2me}、${RUNTIME_NAMES.maopao}`,
    actions: Object.freeze(PHONE_ACTIONS),
    preview: T9_PORTRAIT,
  }),
  flash: Object.freeze({
    id: 'flash',
    name: `${RUNTIME_NAMES.flash}手柄`,
    runtimes: Object.freeze(['flash']),
    runtimeLabel: RUNTIME_NAMES.flash,
    actions: Object.freeze(FLASH_ACTIONS),
    preview: FLASH_PORTRAIT,
  }),
})

export function familyForRuntime(kind) {
  return Object.values(KEYBOARD_FAMILIES).find((family) => family.runtimes.includes(kind)) || null
}

export function actionLabel(family, action) {
  return KEYBOARD_FAMILIES[family]?.actions.find(([id]) => id === action)?.[1] || action
}

const KEY_NAMES = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: '空格', Enter: 'Enter', Escape: 'Esc',
  Backspace: '退格', Delete: 'Delete', ShiftLeft: '左 Shift', ShiftRight: '右 Shift', ControlLeft: '左 Ctrl',
  ControlRight: '右 Ctrl', AltLeft: '左 Alt', AltRight: '右 Alt', Tab: 'Tab', Minus: '-', Equal: '=',
  NumpadMultiply: '小键盘 *', NumpadAdd: '小键盘 +', SoftLeft: '左软键', SoftRight: '右软键',
}

// The standard gamepad mapping (https://w3c.github.io/gamepad/#remapping): what is printed on the controller.
const GAMEPAD_BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', '选择键', '开始键', '左摇杆按下', '右摇杆按下', '十字键上', '十字键下', '十字键左', '十字键右', '主页键']
const GAMEPAD_AXES = [['左摇杆左', '左摇杆右'], ['左摇杆上', '左摇杆下'], ['右摇杆左', '右摇杆右'], ['右摇杆上', '右摇杆下']]

/** A readable name for a control: a keyboard code or key, a gamepad button or axis direction, or a screen key.
 *  `standard: false` for a controller whose buttons the browser could not identify. */
export function controlName(control, { family = 'phone', standard = true } = {}) {
  if (control.startsWith('screen:')) return `屏幕 ${actionLabel(family, control.slice(7))}`
  if (control.startsWith('button:')) {
    const index = Number(control.slice(7))
    return (standard && GAMEPAD_BUTTONS[index]) || `手柄按钮 ${index + 1}`
  }
  const axis = /^axis:(\d+):([+-])$/.exec(control)
  if (axis) {
    const [index, positive] = [Number(axis[1]), axis[2] === '+']
    return (standard && GAMEPAD_AXES[index]?.[Number(positive)]) || `摇杆轴 ${index + 1} ${positive ? '正向' : '负向'}`
  }
  if (KEY_NAMES[control]) return KEY_NAMES[control]
  if (/^Key[A-Z]$/.test(control)) return control.slice(3)
  if (/^Digit\d$/.test(control)) return control.slice(5)
  if (/^Numpad\d$/.test(control)) return `小键盘 ${control.slice(6)}`
  return control
}

/** This window and the same-origin windows above it: a game runs in a frame, and a document only sees the gamepads once
 *  it had their input itself. */
export function gamepadWindows(win = globalThis) {
  const chain = []
  for (let current = win; current && chain.length < 4; current = current.parent) {
    try { void current.navigator } catch { break } // another origin
    if (chain.includes(current)) break
    chain.push(current)
  }
  return chain
}

/** The connected gamepads, of the innermost window that sees any. */
export function connectedPads(win = globalThis) {
  for (const current of gamepadWindows(win)) {
    try {
      const pads = Array.from(current.navigator.getGamepads?.() || []).filter(Boolean)
      if (pads.length) return pads
    } catch {}
  }
  return []
}

/** A controller's own name, without the ids browsers add ("Xbox Controller (STANDARD GAMEPAD Vendor: 045e …)"). */
export const padName = (id) => String(id || '').replace(/\s*\([^)]*\)\s*$/, '').replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').trim() || '手柄'

/** Every gamepad control held down in `pads` ('button:N' or 'axis:N:±'), as the engine names them. */
export function heldGamepadControls(pads) {
  const held = new Set()
  for (const pad of pads || []) {
    Array.from(pad?.buttons || []).forEach((button, index) => { if (button?.pressed) held.add(`button:${index}`) })
    Array.from(pad?.axes || []).forEach((value, index) => {
      if (value <= -0.7) held.add(`axis:${index}:-`)
      if (value >= 0.7) held.add(`axis:${index}:+`)
    })
  }
  return [...held]
}

/**
 * Chord capture where no game (and so no input controller) runs, the same as the engine's captureChord: collects the
 * controls pressed until all of them are let go, then calls onDone(controls); onChange(controls) reports each new one.
 * Controls already held when it starts (e.g. the button that opened it) do not count, nor do more than MAX_CHORD. The
 * page feeds its drawn keyboard through press / release; cancel() ends it without a result.
 */
export function captureChord({ family = 'phone', onDone, onChange, win = globalThis }) {
  const held = new Map() // the key or pad control as it is held -> the control it counts as
  let chord = []
  let pads = new Set(heldGamepadControls(connectedPads(win)))
  const press = (source, control = source) => {
    held.set(source, control)
    if (chord.includes(control) || chord.length >= MAX_CHORD) return
    chord = [...chord, control]
    onChange?.(chord)
  }
  const release = (source) => {
    if (!held.delete(source) || held.size) return
    stop()
    onDone(chord)
  }
  const onKey = (event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    const source = event.code || event.key
    // A phone reads * and # by character, whichever key types them.
    const symbol = family === 'phone' && (event.key === '*' || event.key === '#') && !chord.some((control) => /^Shift(Left|Right)$/.test(control))
    if (event.type === 'keyup') release(source)
    else if (!event.repeat) press(source, symbol ? event.key : source)
  }
  // A key let go while another window has the focus never reports its release: start over.
  const onBlur = () => {
    held.clear()
    chord = []
    onChange?.(chord)
  }
  const timer = win.setInterval(() => {
    const now = new Set(heldGamepadControls(connectedPads(win)))
    for (const control of now) if (!pads.has(control)) press(control)
    for (const control of pads) if (!now.has(control)) release(control)
    pads = now
  }, 16)
  function stop() {
    win.clearInterval(timer)
    win.removeEventListener('keydown', onKey, true)
    win.removeEventListener('keyup', onKey, true)
    win.removeEventListener('blur', onBlur)
  }
  win.addEventListener('keydown', onKey, true)
  win.addEventListener('keyup', onKey, true)
  win.addEventListener('blur', onBlur)
  return { press, release, cancel: stop }
}

/** The family action a key of a drawn keypad stands for (the 「键盘」 page edits or captures it when it is tapped). */
export function previewAction(family, unit) {
  if (!unit) return null
  if (family === 'flash') return flashActionOf(unit)
  return PHONE_ACTION_IDS.has(unit.value) ? unit.value : null
}

// What a screen key does in each family. Phone runtimes take actions: a key that carries a keyboard code acts like
// that key on a physical keyboard (the family's 按键映射), and controller-style buttons have a fixed meaning.
const PHONE_BUTTON_ACTIONS = Object.freeze({
  'flash-a': 'ok', 'flash-b': 'back', 'button-a': 'ok', 'button-b': 'back', 'button-x': 'choice', 'button-y': 'clear',
  multiply: 'star', add: 'pound',
})
const PHONE_ACTION_IDS = new Set(PHONE_ACTIONS.map(([id]) => id))

/** The phone action of a screen key (`unit` from KeyboardCanvas), given the game's keyboard bindings. */
export function phoneActionOf(unit, keyboardBindings) {
  if (PHONE_ACTION_IDS.has(unit.value)) return unit.value
  if (PHONE_BUTTON_ACTIONS[unit.keyId]) return PHONE_BUTTON_ACTIONS[unit.keyId]
  const action = keyboardBindings?.[unit.value]
  return PHONE_ACTION_IDS.has(action) ? action : null
}

// Flash games read keyboard keys. A phone-action key sends the key a phone keyboard would; the numeric keypad
// preset's operator keys are named without their Numpad prefix.
const FLASH_ACTION_CODES = Object.freeze({ ret: 'Escape', clear: 'Backspace', star: 'NumpadMultiply', pound: 'NumpadAdd' })
const NUMPAD_CODES = Object.freeze({ Multiply: 'NumpadMultiply', Add: 'NumpadAdd', Divide: 'NumpadDivide', Subtract: 'NumpadSubtract', Decimal: 'NumpadDecimal' })

/** The flash action a screen key stands for, or null for a key that only sends its own keyboard code. Wheel and A / B
 *  keys of the gamepad are known by their part or id: the codes they carry are this game's own choice. */
export function flashActionOf(unit) {
  if (unit.keyId === 'flash-a' || unit.value === 'choice') return 'a'
  if (unit.keyId === 'flash-b' || unit.value === 'back') return 'b'
  if (unit.part) return unit.part === 'center' ? 'ok' : unit.part
  return FLASH_ACTIONS.some(([id]) => id === unit.value) ? unit.value : null
}

/** The keyboard code a screen key sends to a Flash game, given the game's 本游戏按键 (directions, OK, A, B). */
export function flashCodeOf(unit, flashKeys) {
  const value = unit.value
  if (['up', 'down', 'left', 'right'].includes(value)) return directionCodes(flashKeys)[value]
  if (value === 'ok') return flashKeys.ok
  if (value === 'choice') return flashKeys.a
  if (value === 'back') return flashKeys.b
  if (/^num\d$/.test(value)) return `Digit${value.slice(3)}`
  return FLASH_ACTION_CODES[value] || NUMPAD_CODES[value] || value || null
}

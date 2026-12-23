// EmulatorJS uses libretro joypad button indices for each controller. The keyboard code is the target a scheme binds
// (for example `KeyZ` is the console's A button); physical keys, the on-screen gamepad and a real gamepad all map to
// one of these targets before reaching the core.
export const LIBRETRO_KEYS = Object.freeze({
  KeyX: 0, KeyA: 1, KeyV: 2, Enter: 3, ArrowUp: 4, ArrowDown: 5, ArrowLeft: 6, ArrowRight: 7, KeyZ: 8, KeyS: 9, KeyQ: 10, KeyE: 11,
})
export const LIBRETRO_LABELS = Object.freeze({
  KeyZ: 'A', KeyX: 'B', KeyS: 'X', KeyA: 'Y', KeyV: '选择', Enter: '开始',
  ArrowUp: '上', ArrowDown: '下', ArrowLeft: '左', ArrowRight: '右', KeyQ: 'L', KeyE: 'R',
})
export const LIBRETRO_ACTIONS = Object.freeze([
  ['ArrowUp', '上'], ['ArrowDown', '下'], ['ArrowLeft', '左'], ['ArrowRight', '右'],
  ['KeyZ', 'A'], ['KeyX', 'B'], ['KeyS', 'X'], ['KeyA', 'Y'], ['KeyQ', 'L'], ['KeyE', 'R'], ['KeyV', '选择'], ['Enter', '开始'],
].map((pair) => Object.freeze(pair)))

export const LIBRETRO_KEYBOARD_DEFAULTS = Object.freeze({
  KeyZ: 'KeyZ', KeyX: 'KeyX', KeyS: 'KeyS', KeyA: 'KeyA', KeyV: 'KeyV', Enter: 'Enter',
  ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', KeyQ: 'KeyQ', KeyE: 'KeyE',
})
export const LIBRETRO_GAMEPAD_DEFAULTS = Object.freeze({
  'button:0': 'KeyZ', 'button:1': 'KeyX', 'button:2': 'KeyS', 'button:3': 'KeyA',
  'button:4': 'KeyQ', 'button:5': 'KeyE', 'button:8': 'KeyV', 'button:9': 'Enter',
  'button:12': 'ArrowUp', 'button:13': 'ArrowDown', 'button:14': 'ArrowLeft', 'button:15': 'ArrowRight',
  'axis:0:-': 'ArrowLeft', 'axis:0:+': 'ArrowRight', 'axis:1:-': 'ArrowUp', 'axis:1:+': 'ArrowDown',
})

const triggersOf = (...maps) => {
  const triggers = {}
  for (const [control, action] of maps.flatMap((map) => Object.entries(map))) {
    triggers[action] = [...(triggers[action] || []), [control]]
  }
  return Object.freeze(Object.fromEntries(Object.entries(triggers).map(([action, chords]) => [action, Object.freeze(chords.map((chord) => Object.freeze(chord)))])))
}
export const LIBRETRO_DEFAULT_TRIGGERS = triggersOf(LIBRETRO_KEYBOARD_DEFAULTS, LIBRETRO_GAMEPAD_DEFAULTS)

/** Drawn keys whose layout value is a Flash keyboard code: what each one means on a classic console gamepad. */
export const LIBRETRO_UNIT_TARGETS = Object.freeze({
  'flash-a': 'KeyZ', 'button-a': 'KeyZ',
  'flash-b': 'KeyX', 'button-b': 'KeyX',
  'gamepad-x': 'KeyS', 'button-x': 'KeyS',
  'gamepad-y': 'KeyA', 'button-y': 'KeyA',
  'gamepad-l': 'KeyQ', 'gamepad-r': 'KeyE',
  'gamepad-start': 'Enter', 'gamepad-select': 'KeyV',
  'console-up': 'ArrowUp', 'console-down': 'ArrowDown', 'console-left': 'ArrowLeft', 'console-right': 'ArrowRight',
})

// Phone-action values of the shared T9 keypad that carry a keyboard code in the Flash/low-level layout. Only the
// ones that exist in LIBRETRO_KEYS become console buttons; the rest stay unmapped in both editor and runtime.
const LIBRETRO_ACTION_TARGETS = Object.freeze({
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', ok: 'Enter', back: 'KeyX',
})

/** The console button target a drawn screen key or a keyboard key sends. */
export function libretroTargetOf(unit) {
  if (!unit) return null
  const byKey = LIBRETRO_UNIT_TARGETS[unit.keyId || unit.id]
  if (byKey) return byKey
  if (Object.hasOwn(LIBRETRO_KEYS, unit.value)) return unit.value
  return LIBRETRO_ACTION_TARGETS[unit.value] || null
}

export function createLibretroInput(gameFile, simulate, engine = globalThis.InputMapping) {
  if (!engine?.create) return null
  const sink = (pressed) => (code) => {
    const index = LIBRETRO_KEYS[code]
    if (index === undefined) return
    simulate?.(index, pressed)
  }
  return engine.create({
    family: 'libretro', gameId: `libretro:${gameFile}`, keyboard: true, gamepad: true,
    trustedOnly: true, repeat: false,
    sink: { press: sink(1), release: sink(0) },
  })
}

/** The drawn layout with every console key's value replaced by its libretro target (and the scheme's own overrides). */
export function applyLibretroTargets(layout, overrides) {
  const targetOf = (unit, value) => overrides?.[unit.id] || libretroTargetOf(unit) || value
  return {
    ...layout,
    keys: layout.keys.map((key) => {
      if (key.shape === 'wheel') {
        const wheel = { ...key.wheel }
        for (const part of ['up', 'down', 'left', 'right', 'center']) {
          if (!wheel[part]) continue
          const id = `${key.id}:${part}`
          wheel[part] = targetOf({ id, keyId: key.id, part, value: wheel[part] }, wheel[part])
        }
        return { ...key, wheel }
      }
      const id = key.id
      return { ...key, value: targetOf({ id, keyId: key.id, value: key.value }, key.value), secondaryLegend: undefined }
    }),
  }
}

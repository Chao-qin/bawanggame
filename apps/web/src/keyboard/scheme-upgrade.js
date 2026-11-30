// Schemes as they were stored before a Flash game's triggers named keyboard codes (xiaochao.input.schemes.v1): they named
// the seven actions of the Flash gamepad, and each game said which key an action sends (xiaochao.flashKeys.v1). Read once,
// when there is no newer store, and left as they are.

export const OLD_SCHEMES_KEY = 'xiaochao.input.schemes.v1'
export const OLD_FLASH_KEYS = 'xiaochao.flashKeys.v1'
const EVERY_GAME = '*'

const ACTION_KEYS = ['Space', 'Enter', 'ShiftLeft', 'ControlLeft', 'KeyZ', 'KeyX', 'KeyC', 'KeyA', 'KeyS', 'KeyD']
const DIRECTIONS = {
  arrows: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
  wasd: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
}
const DEFAULTS = { directions: 'arrows', ok: 'Enter', a: 'Space', b: 'KeyX' }
// The gamepad triggers of a scheme that kept the defaults.
const DEFAULT_TRIGGERS = {
  a: [['button:0'], ['button:2']], b: [['button:1'], ['button:3']], ok: [['button:9']],
  up: [['button:12'], ['axis:1:-']], down: [['button:13'], ['axis:1:+']], left: [['button:14'], ['axis:0:-']], right: [['button:15'], ['axis:0:+']],
}
// The drawn keys that sent an action, by the keyboard they are on.
const ACTION_UNITS = {
  gamepad: { 'flash-dpad:up': 'up', 'flash-dpad:down': 'down', 'flash-dpad:left': 'left', 'flash-dpad:right': 'right', 'flash-dpad:center': 'ok', 'flash-a': 'a', 'flash-b': 'b' },
  t9: { 'dpad:up': 'up', 'dpad:down': 'down', 'dpad:left': 'left', 'dpad:right': 'right', 'dpad:center': 'ok', choice: 'a', back: 'b' },
}

const isMap = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export function readOld(storage, key) {
  try { return JSON.parse(storage?.getItem(key) || 'null') } catch { return null }
}

/** Every game's old Flash keys as { action: code }; `of(game)` for a game, or for every game without its own. */
export function oldFlashKeys(storage) {
  const saved = readOld(storage, OLD_FLASH_KEYS)
  const all = isMap(saved) ? saved : {}
  const codes = (game) => {
    const own = Object.hasOwn(all, game) ? all[game] : all[EVERY_GAME]
    const keys = isMap(own) ? own : {}
    const action = (name) => (ACTION_KEYS.includes(keys[name]) ? keys[name] : DEFAULTS[name])
    return { ...DIRECTIONS[Object.hasOwn(DIRECTIONS, keys.directions) ? keys.directions : DEFAULTS.directions], ok: action('ok'), a: action('a'), b: action('b') }
  }
  // A scheme names a game installed in this browser 「local:<id>」; the old keys had the bare id, which is no file name.
  return { games: Object.keys(all).filter((game) => game !== EVERY_GAME), of: (game) => codes(game ? game.replace(/^local:/, '') : EVERY_GAME) }
}

export const oldGameId = (game) => (/\.swf$/i.test(game) ? game : `local:${game}`)

/** Triggers that name actions, as ones that name the codes the actions sent. */
export function codeTriggers(triggers, codes) {
  const screen = (control) => (typeof control === 'string' && Object.hasOwn(codes, control.slice(7)) && control.startsWith('screen:') ? `screen:${codes[control.slice(7)]}` : control)
  const result = {}
  for (const [action, chords] of Object.entries(isMap(triggers) ? triggers : {})) {
    if (!Object.hasOwn(codes, action) || !Array.isArray(chords)) continue
    result[codes[action]] = [...(result[codes[action]] || []), ...chords.map((chord) => (Array.isArray(chord) ? chord.map(screen) : chord))]
  }
  return result
}

const same = (a, b) => Object.keys(a).every((name) => a[name] === b[name])

/** A stored Flash scheme with codes for actions: its triggers, and the drawn keys that did not send their default. */
export function upgradeFlash(scheme, codes) {
  const defaults = { ...DIRECTIONS.arrows, ok: DEFAULTS.ok, a: DEFAULTS.a, b: DEFAULTS.b }
  const keys = {}
  for (const [keypad, units] of Object.entries(ACTION_UNITS)) {
    for (const [unit, action] of Object.entries(units)) {
      if (codes[action] !== defaults[action]) keys[keypad] = { ...keys[keypad], [unit]: codes[action] }
    }
  }
  const triggers = isMap(scheme.triggers) ? scheme.triggers : same(defaults, codes) ? null : DEFAULT_TRIGGERS
  return { ...scheme, triggers: triggers && codeTriggers(triggers, codes), keys }
}

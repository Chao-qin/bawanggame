import { SCREEN_KEYPADS } from '../keyboard/system.js'
import { browserStorage } from '../storage.js'

// How a runtime family shows its game (the 设置 sheet: 键盘 and 画面 tabs), chosen once for every game of that family.
//   style:     any on-screen keyboard of the catalog (keyboard/system.js SCREEN_KEYPADS: T9, gamepad, D-pad + ABXY,
//              numeric keypad, 60% / 75% / TKL / full-size keyboards); J2ME and MRP default to 't9' and also offer
//              'classic', the original DOM keypad (custom touch layouts live there); Flash defaults to 'gamepad'
//   visible:   whether the on-screen keypad is shown (the toolbar toggles it); a mouse device starts with the Flash
//              keypad hidden
//   placement: 'auto' (default) the four- and six-key gamepads float over the screen, every other keypad is docked
//              'docked' the keypad takes its own space and the game screen fits the rest
//              'floating' the game screen fills the stage and the keypad floats over it
//   opacity:   'auto' (docked opaque, floating translucent) or a fixed opacity
//   layout:    'auto' follows the screen; 'portrait' keypad under the screen; 'landscape' keypad halves beside it
//   fit:       how the game screen fills its box: 'contain' whole picture, 'width' fill the width, 'height' fill the
//              height (the other axis is cropped when the picture is larger)
//   scale:     default size of the floating keypad, 0.6–1.6 (the settings slider; a piece may override it)
//   scales:    per-piece size overrides set from the piece's own menu ('portrait:nav', 'landscape:actions', …)
//   swap:      a split keypad's halves trade sides in landscape and in a floating portrait gamepad (directions on
//              the right, actions on the left)
//   offsets:   where each floating keypad piece was dragged, per piece ('portrait:full', 'landscape:nav', …), as
//              [x, y] fractions of the stage size from the piece's own place
export const KEYPAD_PREFS_EVENT = 'xiaochao:keypadprefs'

const CANVAS_STYLES = SCREEN_KEYPADS.map((keypad) => keypad.id)
// Classic-console pads are for the classic-host family only; Java/Flash keep their existing keypad lists.
const GENERIC_STYLES = SCREEN_KEYPADS.filter((keypad) => !keypad.id.startsWith('retro-')).map((keypad) => keypad.id)
const firstThen = (first) => Object.freeze([first, ...GENERIC_STYLES.filter((id) => id !== first)])

export const PLACEMENTS = Object.freeze(['auto', 'docked', 'floating'])
export const OPACITIES = Object.freeze(['auto', '1', '0.8', '0.6', '0.4'])
export const LAYOUTS = Object.freeze(['auto', 'portrait', 'landscape'])
export const FITS = Object.freeze(['contain', 'width', 'height'])
const FLOATING_OPACITY = 0.6
export const SCALE_RANGE = Object.freeze({ min: 0.6, max: 1.6, step: 0.1 })

export const KEYPAD_FAMILIES = Object.freeze({
  phone: Object.freeze({
    storageKey: 'xiaochao.runtimeKeypad.v1',
    styles: Object.freeze([...firstThen('t9'), 'classic']),
    // Styles whose keypad can float over the screen: every drawn keyboard, not the classic DOM keypad.
    floating: Object.freeze(CANVAS_STYLES),
    defaults: Object.freeze({ style: 't9', visible: true, placement: 'auto', opacity: 'auto', layout: 'auto', fit: 'contain', scale: 1, scales: Object.freeze({}), swap: false, offsets: Object.freeze({}) }),
  }),
  flash: Object.freeze({
    storageKey: 'xiaochao.flashKeypad.v1',
    styles: firstThen('gamepad'),
    floating: Object.freeze(CANVAS_STYLES),
    defaults: Object.freeze({ style: 'gamepad', visible: true, placement: 'auto', opacity: 'auto', layout: 'auto', fit: 'contain', scale: 1, scales: Object.freeze({}), swap: false, offsets: Object.freeze({}) }),
    // A mouse-and-keyboard device keeps a clear screen until the player asks for the keys.
    fineVisible: false,
  }),
  libretro: Object.freeze({
    storageKey: 'xiaochao.libretroKeypad.v1',
    // The classic-console pads lead (NES / GB-GBC / GBA / six-button), followed by the generic gamepad and keyboards.
    styles: Object.freeze([...new Set(['retro-nes', 'retro-gb', 'retro-gba', 'retro-six', 'gamepad-6', ...GENERIC_STYLES])]),
    floating: Object.freeze(CANVAS_STYLES),
    defaults: Object.freeze({ style: 'gamepad-6', visible: true, placement: 'auto', opacity: 'auto', layout: 'auto', fit: 'contain', scale: 1, scales: Object.freeze({}), swap: false, offsets: Object.freeze({}) }),
    fineVisible: false,
  }),
})

export const KEYPAD_PREFS_KEY = KEYPAD_FAMILIES.phone.storageKey
export const DEFAULT_KEYPAD_PREFS = KEYPAD_FAMILIES.phone.defaults

const familyOf = (family) => KEYPAD_FAMILIES[family] || KEYPAD_FAMILIES.phone

function defaultsFor(family) {
  const { defaults, fineVisible } = familyOf(family)
  let fine = false
  try { fine = fineVisible != null && !globalThis.matchMedia?.('(pointer: coarse)')?.matches && Boolean(globalThis.matchMedia?.('(pointer: fine)')?.matches) } catch {}
  return fine ? { ...defaults, visible: fineVisible } : defaults
}

export function clampScale(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 1
  const stepped = Math.round(number / SCALE_RANGE.step) * SCALE_RANGE.step
  return Math.round(Math.min(SCALE_RANGE.max, Math.max(SCALE_RANGE.min, stepped)) * 10) / 10
}

function normalizeOffsets(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const offsets = {}
  for (const [piece, point] of Object.entries(value)) {
    if (!/^(portrait|landscape):[a-z]+$/.test(piece) || !Array.isArray(point) || point.length !== 2) continue
    const [x, y] = point.map(Number)
    if (Number.isFinite(x) && Number.isFinite(y)) offsets[piece] = [Math.min(1, Math.max(-1, x)), Math.min(1, Math.max(-1, y))]
  }
  return offsets
}

function normalizeScales(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const scales = {}
  for (const [piece, scale] of Object.entries(value)) {
    if (!/^(portrait|landscape):[a-z]+$/.test(piece)) continue
    const number = Number(scale)
    if (Number.isFinite(number)) scales[piece] = clampScale(number)
  }
  return scales
}

export function normalizeKeypadPrefs(value, family = 'phone') {
  const { styles } = familyOf(family)
  const defaults = defaultsFor(family)
  const source = value && typeof value === 'object' ? value : {}
  const pick = (list, key) => (list.includes(source[key]) ? source[key] : defaults[key])
  return {
    style: pick(styles, 'style'),
    // The Flash 'hidden' style of the first release is the keypad switched off.
    visible: typeof source.visible === 'boolean' ? source.visible : source.style === 'hidden' ? false : defaults.visible,
    placement: pick(PLACEMENTS, 'placement'),
    opacity: pick(OPACITIES, 'opacity'),
    layout: pick(LAYOUTS, 'layout'),
    fit: pick(FITS, 'fit'),
    scale: source.scale == null ? defaults.scale : clampScale(source.scale),
    scales: normalizeScales(source.scales),
    swap: typeof source.swap === 'boolean' ? source.swap : defaults.swap,
    offsets: normalizeOffsets(source.offsets),
  }
}

// Asks for it from the classic scripts of the simulator.
export const KEYPAD_RESET_EVENT = 'xiaochao:keypadreset'
/** The family-wide floating place and size: the settings page's 「恢复默认」 patch. */
export const DEFAULT_PLACE = Object.freeze({ offsets: Object.freeze({}), scales: Object.freeze({}), scale: 1 })

// The two-thumb gamepads (the original A/B one keeps its old docked default). Derive from the same registry flag the
// corner placement uses, so a future corner gamepad cannot be left out of the auto-float rule.
const FLOATING_PAD_STYLES = new Set(SCREEN_KEYPADS.filter((keypad) => keypad.corner).map((keypad) => keypad.id))

/** The placement the stage actually uses: a style that cannot float is always docked; with 'auto' the two-thumb
 *  gamepads float over the picture and every other keyboard is docked. */
export function effectivePlacement(prefs, family = 'phone') {
  if (!familyOf(family).floating.includes(prefs.style)) return 'docked'
  if (prefs.placement === 'auto') return FLOATING_PAD_STYLES.has(prefs.style) ? 'floating' : 'docked'
  return prefs.placement
}

/** The keypad opacity the stage uses: 'auto' is opaque docked and translucent floating. */
export function effectiveOpacity(prefs, family = 'phone') {
  if (prefs.opacity !== 'auto') return Number(prefs.opacity)
  return effectivePlacement(prefs, family) === 'floating' ? FLOATING_OPACITY : 1
}

/** The layout a stage uses: the chosen one, or the screen's own orientation. */
export function effectiveLayout(prefs, screenOrientation) {
  return prefs.layout === 'auto' ? screenOrientation : prefs.layout
}

// A choice that could not be saved holds while the page is open: every component reads it from here.
const unsaved = new WeakMap()

export function readKeypadPrefs(storage = browserStorage(), family = 'phone') {
  const kept = storage && unsaved.get(storage)?.[familyOf(family).storageKey]
  if (kept) return kept
  try {
    return normalizeKeypadPrefs(JSON.parse(storage?.getItem(familyOf(family).storageKey) || 'null'), family)
  } catch {
    return { ...defaultsFor(family) }
  }
}

/** Saves the merged prefs and tells every keypad in this document; returns what was saved. */
export function writeKeypadPrefs(patch, { storage = browserStorage(), target = globalThis, family = 'phone' } = {}) {
  const next = normalizeKeypadPrefs({ ...readKeypadPrefs(storage, family), ...patch }, family)
  const { storageKey } = familyOf(family)
  try {
    storage?.setItem(storageKey, JSON.stringify(next))
    if (storage) delete unsaved.get(storage)?.[storageKey]
  } catch {
    unsaved.set(storage, { ...unsaved.get(storage), [storageKey]: next })
  }
  try { target?.dispatchEvent?.(new CustomEvent(KEYPAD_PREFS_EVENT, { detail: next })) } catch {}
  return next
}

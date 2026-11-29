// Vibration a game asks for (J2ME Display.vibrate and Nokia DeviceControl, MRP shake): on the connected gamepads that
// can rumble, else on the phone. The emulators reach it through window.__XIAOCHAO_RUMBLE__ (installRumble).
import { vibratePhone, windowChain } from './haptics.js'

export const RUMBLE_KEY = 'xiaochao.rumble.v1'
export const RUMBLE_EVENT = 'xiaochao:rumble'
export const RUMBLE_STRENGTHS = Object.freeze([0.4, 0.7, 1])
const DEFAULTS = Object.freeze({ enabled: true, strength: 0.7, keys: false, phone: true })
// Browsers refuse a longer gamepad effect and the app host shortens a longer vibration: longer ones are sent in parts.
const SEGMENT_MS = 5000
const KEY_MS = 30
const TEST_MS = 400

export function readRumble() {
  let saved = null
  try { saved = JSON.parse(globalThis.localStorage.getItem(RUMBLE_KEY)) } catch {}
  const prefs = { ...DEFAULTS }
  for (const name of ['enabled', 'keys', 'phone']) if (typeof saved?.[name] === 'boolean') prefs[name] = saved[name]
  if (RUMBLE_STRENGTHS.includes(saved?.strength)) prefs.strength = saved.strength
  return prefs
}

/** Saves the merged choice and tells this document; returns what is in effect afterwards. */
export function writeRumble(patch) {
  try { globalThis.localStorage.setItem(RUMBLE_KEY, JSON.stringify({ ...readRumble(), ...patch })) } catch {}
  const next = readRumble()
  if (!next.enabled) stopRumble()
  try { globalThis.window.dispatchEvent(new CustomEvent(RUMBLE_EVENT, { detail: next })) } catch {}
  return next
}

// The document that sees the gamepads: a frame's own may not have had their input yet.
function connectedPads() {
  for (const win of windowChain(globalThis.window)) {
    try {
      const pads = Array.from(win.navigator.getGamepads?.() || []).filter(Boolean)
      if (pads.length) return pads
    } catch {}
  }
  return []
}

const canRumble = (pad) => typeof pad.vibrationActuator?.playEffect === 'function' || typeof pad.hapticActuators?.[0]?.pulse === 'function'

// Both calls return a promise the browser may reject (an effect it does not support, a newer effect, a hidden page).
function quietly(call) {
  try { Promise.resolve(call()).catch(() => {}) } catch {}
}

function playPad(pad, duration, magnitude) {
  quietly(() => (typeof pad.vibrationActuator?.playEffect === 'function'
    ? pad.vibrationActuator.playEffect('dual-rumble', { startDelay: 0, duration, strongMagnitude: magnitude, weakMagnitude: magnitude })
    : pad.hapticActuators[0].pulse(magnitude, duration)))
}

function stopPad(pad) {
  if (typeof pad.vibrationActuator?.reset === 'function') quietly(() => pad.vibrationActuator.reset())
  else playPad(pad, 1, 0)
}

let current = null // the running vibration: { timer, pads, phone }

/** Vibrates for `ms` at `level` (0–1 of the player's own strength), replacing a running vibration. */
export function startRumble(ms, { level = 1 } = {}) {
  stopRumble()
  const prefs = readRumble()
  const magnitude = Math.min(1, Math.max(0, Number(level) || 0)) * prefs.strength
  let remaining = Math.round(Number(ms))
  if (!prefs.enabled || !magnitude || !(remaining > 0) || globalThis.document?.hidden) return
  const run = { timer: 0, pads: [], phone: false }
  current = run
  const segment = () => {
    if (!(remaining > 0)) {
      current = null
      return
    }
    const duration = Math.min(remaining, SEGMENT_MS)
    remaining -= duration
    // Looked up for every part: a gamepad may come or go while a long vibration runs.
    run.pads = connectedPads().filter(canRumble)
    if (run.pads.length) run.pads.forEach((pad) => playPad(pad, duration, magnitude))
    else if (prefs.phone) run.phone = vibratePhone(duration) || run.phone
    run.timer = setTimeout(segment, duration)
  }
  segment()
}

export function stopRumble() {
  if (!current) return
  const run = current
  current = null
  clearTimeout(run.timer)
  run.pads.forEach(stopPad)
  if (run.phone) vibratePhone(0)
}

/** What is connected: whether any gamepad, whether one of them can rumble, and their names. */
export function rumbleSupport() {
  const pads = connectedPads()
  return { connected: pads.length > 0, rumble: pads.some(canRumble), names: pads.map((pad) => pad.id) }
}

export function testRumble() {
  startRumble(TEST_MS)
}

// The short pulse of a gamepad key press. A vibration of the game is not cut short by it.
function keyRumble() {
  const prefs = readRumble()
  if (!prefs.enabled || !prefs.keys || current) return
  connectedPads().filter(canRumble).forEach((pad) => playPad(pad, KEY_MS, prefs.strength))
}

/** Gives `win` the channel its emulator and input engine use, and stops vibrating when its page goes or hides, or the
 *  app goes to the background (its WebView may keep the page visible; the app window gets the host's message). */
export function installRumble(win) {
  win.__XIAOCHAO_RUMBLE__ = { start: (ms, level) => startRumble(ms, { level }), stop: stopRumble, key: keyRumble }
  const onHost = (event) => { if (event.detail === false) stopRumble() }
  const windows = windowChain(win)
  for (const current of windows) current.addEventListener('xiaochao:hostactive', onHost)
  win.addEventListener('pagehide', () => {
    stopRumble()
    for (const current of windows) if (current !== win) current.removeEventListener('xiaochao:hostactive', onHost)
  })
  win.document.addEventListener('visibilitychange', () => { if (win.document.hidden) stopRumble() })
}

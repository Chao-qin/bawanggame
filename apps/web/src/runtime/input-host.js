// V2 InputHost contract: every device family produces the same semantic events, and pointer coordinates always pass
// through DisplayHost's transform. The runtimes keep their existing key bindings; this layer only decides what is held
// and when a release/flush must be sent, so exiting a game cannot leave a key stuck.
import { contentToScreen, screenToContent } from './display-host.js'

export const INPUT_FAMILIES = ['touch', 'keyboard', 'gamepad', 'pointer', 'ime']
export const INPUT_LAYOUTS = ['docked', 'floating', 'split', 'hidden']
export const INPUT_PHASES = ['down', 'up', 'move']

const clamp01 = (value) => Math.min(1, Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0))

export function normalizeInputSettings(value = {}) {
  return {
    family: INPUT_FAMILIES.includes(value.family) ? value.family : 'touch',
    layout: INPUT_LAYOUTS.includes(value.layout) ? value.layout : 'docked',
    opacity: Number.isFinite(Number(value.opacity)) ? Math.min(1, Math.max(0.4, Number(value.opacity))) : 0.8,
    haptics: value.haptics !== false,
  }
}

/**
 * Routes semantic input and keeps the held set. `display` is a DisplayHost box: pointer points are converted to the
 * game's normalized content coordinates before they reach the runtime. `emit` receives
 * `{type:'key'|'axis'|'pointer', ...}`; `flush` releases everything still held.
 */
export function createInputRouter({ display, emit } = {}) {
  const keys = new Set()
  const pointers = new Map()
  const axes = new Map()
  const send = (event) => emit?.(event)

  return {
    held: () => ({ keys: [...keys], pointers: [...pointers.entries()].map(([id, value]) => ({ id, ...value })), axes: Object.fromEntries(axes) }),
    key(code, phase = 'down') {
      const value = String(code || '')
      if (!value || !INPUT_PHASES.includes(phase)) return
      if (phase === 'up') keys.delete(value)
      else keys.add(value)
      send({ type: 'key', code: value, phase })
    },
    axis(name, value) {
      const key = String(name || '')
      if (!key) return
      const next = Math.min(1, Math.max(-1, Number.isFinite(Number(value)) ? Number(value) : 0))
      if (next) axes.set(key, next)
      else axes.delete(key)
      send({ type: 'axis', name: key, value: next })
    },
    pointer(point, { id = 'primary', phase = 'down' } = {}) {
      if (!INPUT_PHASES.includes(phase)) return
      if (phase === 'up') {
        pointers.delete(id)
        send({ type: 'pointer', id, phase, x: clamp01(point?.x), y: clamp01(point?.y) })
        return
      }
      const local = display ? screenToContent(point, display) : { x: clamp01(point?.x), y: clamp01(point?.y) }
      pointers.set(id, local)
      send({ type: 'pointer', id, phase, ...local })
    },
    /** The inverse mapping is exposed for a HUD that needs to draw a pointer back over the stage. */
    toScreen(point) {
      return display ? contentToScreen(point, display) : { x: clamp01(point?.x), y: clamp01(point?.y) }
    },
    flush() {
      for (const code of keys) send({ type: 'key', code, phase: 'up' })
      for (const [id, value] of pointers) send({ type: 'pointer', id, phase: 'up', ...value })
      for (const name of axes.keys()) send({ type: 'axis', name, value: 0 })
      keys.clear()
      pointers.clear()
      axes.clear()
    },
  }
}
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
  const controls = new Map()
  const send = (event) => emit?.(event)

  return {
    held: () => ({ keys: [...keys], pointers: [...pointers.entries()].map(([id, value]) => ({ id, ...value })), axes: Object.fromEntries(axes), controls: [...controls.entries()] }),
    key(code, phase = 'down') {
      const value = String(code || '')
      if (!value || !INPUT_PHASES.includes(phase)) return
      if (phase === 'up') keys.delete(value)
      else keys.add(value)
      send({ type: 'key', code: value, phase })
    },
    /** A runtime control such as `screen:up` or a Flash keyboard code, with the source that holds it. */
    control(control, phase = 'down', { source = 'default', label = '' } = {}) {
      const value = String(control || '')
      if (!value || !INPUT_PHASES.includes(phase)) return
      const id = `${source}|${value}`
      if (phase === 'up') controls.delete(id)
      else controls.set(id, { control: value, source, label })
      send({ type: 'control', control: value, source, label, phase })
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
      for (const value of controls.values()) send({ type: 'control', control: value.control, source: value.source, label: value.label, phase: 'up' })
      keys.clear()
      pointers.clear()
      axes.clear()
      controls.clear()
    },
  }
}
/**
 * Adapts the existing runtime input controller (keymap.js / mrp-runtime.js / Ruffle's controller) to InputHost. The
 * controller is resolved at emit time because it can be created after the player mounts. Screen keys and physical
 * controls keep their source/label semantics; InputHost owns the held set and the exit flush.
 */
export function createControllerInputBridge(controller) {
  const input = createInputRouter({
    emit: (event) => {
      if (event.type !== 'control') return
      const api = controller || globalThis.__XIAOCHAO_INPUT_CONTROLLER__
      if (!api) return
      if (event.phase === 'up') api.release(event.source, event.control)
      else api.press(event.source, event.control, event.label)
    },
  })
  return {
    press: (source, control, label = '') => input.control(control, 'down', { source, label }),
    release: (source, control) => input.control(control, 'up', { source }),
    flush: () => input.flush(),
    held: () => input.held(),
    router: input,
  }
}
